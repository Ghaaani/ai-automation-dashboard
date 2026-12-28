<?php

namespace Tests\Feature;

use App\Ai\AiGateway;
use App\Models\AiKey;
use App\Models\UsageRecord;
use Illuminate\Http\Client\Factory;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** OpenAI is never called here. Its answers are stand-ins in the form its documentation shows. */
class AiTest extends TestCase
{
    private const KEY = 'sk-test-0123456789abcdefWXYZ';

    private static function answer(string $text, array $more = []): array
    {
        return ['id' => 'resp_1', 'status' => 'completed', 'output' => [
            ['type' => 'reasoning', 'summary' => []],
            ['type' => 'message', 'role' => 'assistant', 'content' => [['type' => 'output_text', 'text' => $text, 'annotations' => []]]],
        ], 'usage' => ['input_tokens' => 1000, 'output_tokens' => 200, 'total_tokens' => 1200], ...$more];
    }

    private function useKey(): void
    {
        config(['dashboard.ai.mode' => 'auto']);
        $this->putJson('/api/v1/ai-key', ['key' => self::KEY])->assertOk()->assertJsonPath('data.provider', 'openai')->assertJsonPath('data.own_key.last_four', 'WXYZ');
    }

    public function test_the_key_goes_in_and_never_comes_out(): void
    {
        $this->signIn();
        $this->useKey();

        $this->assertStringNotContainsString(self::KEY, $this->getJson('/api/v1/ai-key')->getContent());
        $this->assertStringNotContainsString(self::KEY, AiKey::query()->toBase()->value('secret'));
        $this->putJson('/api/v1/ai-key', ['key' => 'hello, this is not a key at all'])->assertUnprocessable();

        $this->deleteJson('/api/v1/ai-key')->assertNoContent();
        $this->getJson('/api/v1/ai-key')->assertJsonPath('data.provider', 'demo')->assertJsonPath('data.own_key', null);
    }

    public function test_an_ai_step_asks_openai_for_named_fields(): void
    {
        $user = $this->signIn();
        $this->useKey();
        Http::fake(['api.openai.com/v1/responses' => Http::response(self::answer('{"topic":"billing","score":4}'))]);

        $run = $this->runNow($this->workflow($user, self::oneStep('ai', [
            'prompt' => 'Sort: {{start.message}}', 'system' => 'Be exact', 'answer' => 'fields', 'model' => 'gpt-6.1-terra',
            'fields' => [['name' => 'topic', 'type' => 'choice', 'options' => ['billing', 'other']], ['name' => 'score', 'type' => 'number']],
        ], '{{step.topic}} {{step.score}}')), ['message' => 'My invoice']);

        $this->assertSame(['answer' => 'billing 4'], $run->output);
        Http::assertSent(function ($r) {
            $schema = $r['text']['format']['schema'];

            return $r->hasHeader('Authorization', 'Bearer '.self::KEY) && $r['store'] === false && $r['instructions'] === 'Be exact'
                && $r['input'] === [['role' => 'user', 'content' => 'Sort: My invoice']] && $r['text']['format']['strict'] === true
                && $schema['properties']['topic']['enum'] === ['billing', 'other'] && $schema['additionalProperties'] === false && $schema['required'] === ['topic', 'score'];
        });
        // 1000 x $1 + 200 x $5, per million tokens
        $this->assertDatabaseHas('usage_records', ['run_id' => $run->id, 'provider' => 'openai', 'input_tokens' => 1000, 'output_tokens' => 200, 'cost_micros' => 2000]);
    }

    public function test_openai_problems_become_clear_sentences_without_the_key(): void
    {
        $user = $this->signIn();
        $this->useKey();
        $workflow = $this->workflow($user, self::oneStep('ai', ['prompt' => 'x', 'retries' => 1]));

        foreach ([
            [401, ['message' => 'Incorrect API key provided: sk-test-0123*WXYZ'], 'did not accept the API key', 1],
            [429, ['code' => 'insufficient_quota'], 'no credit left', 1],
            [404, ['code' => 'model_not_found'], 'does not know this model', 1],
            [429, ['code' => 'rate_limit_exceeded'], 'slow down', 2],
            [500, [], 'problem on its side', 2],
        ] as [$status, $error, $says, $calls]) {
            Http::swap(new Factory);
            Http::fake(['*' => Http::response(['error' => $error], $status)]);
            $run = $this->runNow($workflow);

            $this->assertStringContainsString($says, (string) $run->error);
            Http::assertSentCount($calls);
            $this->assertStringNotContainsString('sk-test', $this->getJson("/api/v1/runs/{$run->id}")->getContent());
        }
        $this->assertDatabaseCount('usage_records', 0);
    }

    public function test_an_answer_in_the_wrong_form_is_not_passed_on(): void
    {
        $user = $this->signIn();
        $this->useKey();
        $workflow = $this->workflow($user, self::oneStep('ai', ['prompt' => 'x', 'answer' => 'fields', 'fields' => [['name' => 'ok', 'type' => 'boolean']]]));

        foreach (['{"ok":"yes"}' => 'no usable value', 'Sure! Here it is' => 'not answer in the form'] as $text => $says) {
            Http::swap(new Factory);
            Http::fake(['*' => Http::response(self::answer($text))]);
            $this->assertStringContainsString($says, (string) $this->runNow($workflow)->error);
        }
        Http::swap(new Factory);
        Http::fake(['*' => Http::response(self::answer('{"ok":tr', ['status' => 'incomplete', 'incomplete_details' => ['reason' => 'max_output_tokens']]))]);
        $this->assertStringContainsString('cut off', (string) $this->runNow($workflow)->error);
    }

    public function test_the_chat_streams_and_remembers(): void
    {
        $this->signIn();
        $this->useKey();
        $stream = "event: response.created\ndata: {\"type\":\"response.created\"}\n\n"
            ."event: response.output_text.delta\r\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"Hel\"}\r\n\r\n"
            ."event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"lo\"}\n\n"
            .'data: '.json_encode(['type' => 'response.completed', 'response' => self::answer('Hello')])."\n\n";
        Http::fake(['*' => Http::response($stream)]);

        $chat = $this->postJson('/api/v1/chats', ['system' => 'Be kind'])->assertCreated()->json('data.id');
        $body = $this->postJson("/api/v1/chats/{$chat}/messages", ['content' => 'Hi there'])->assertOk()->streamedContent();

        $this->assertStringContainsString("event: text\ndata: {\"text\":\"Hel\"}", $body);
        $this->assertStringContainsString('event: done', $body);
        $this->getJson("/api/v1/chats/{$chat}")->assertJsonPath('data.title', 'Hi there')
            ->assertJsonPath('data.messages.1.content', 'Hello')->assertJsonPath('data.messages.1.tokens', 1200);

        $this->postJson("/api/v1/chats/{$chat}/messages", ['content' => 'And now?'])->streamedContent();
        Http::assertSent(fn ($r) => $r['stream'] === true && $r['instructions'] === 'Be kind' && array_column($r['input'], 'content') === ['Hi there', 'Hello', 'And now?']);
    }

    public function test_a_chat_answer_that_breaks_off_is_saved_as_failed(): void
    {
        $this->signIn();
        $this->useKey();
        Http::fake(['*' => Http::response("data: {\"type\":\"response.output_text.delta\",\"delta\":\"Half an\"}\n\n")]);
        $chat = $this->postJson('/api/v1/chats')->json('data.id');

        $this->assertStringContainsString('event: problem', $this->postJson("/api/v1/chats/{$chat}/messages", ['content' => 'Hi'])->streamedContent());
        $this->getJson("/api/v1/chats/{$chat}")->assertJsonPath('data.messages.1.status', 'failed')->assertJsonPath('data.messages.1.content', 'Half an');
    }

    public function test_the_daily_limit_warns_and_then_stops(): void
    {
        $user = $this->signIn();
        $this->patchJson('/api/v1/me', ['settings' => ['daily_token_limit' => 100]]);
        $user->refresh();
        $user->usage()->save(new UsageRecord(['source' => 'chat', 'provider' => 'demo', 'model' => 'gpt-6-luna', 'input_tokens' => 70, 'output_tokens' => 0, 'cost_micros' => 0, 'created_at' => now()]));
        $workflow = $this->workflow($user, self::oneStep('ai', ['prompt' => 'Hi']));

        $this->assertSame('succeeded', $this->runNow($workflow)->status->value);
        $this->assertDatabaseHas('notifications', ['type' => 'usage_alert', 'dedupe_key' => 'usage:limit:'.now()->toDateString()]);

        $this->assertStringContainsString('daily limit of 100 tokens', (string) $this->runNow($workflow)->error);
        $this->travel(1)->days();
        $this->assertSame('succeeded', $this->runNow($workflow)->status->value);
    }

    public function test_demo_answers_say_so_and_cost_nothing(): void
    {
        $user = $this->signIn();
        $run = $this->runNow($this->workflow($user, self::oneStep('ai', ['prompt' => 'Hello there.'], '{{step.text}}')));

        $this->assertStringStartsWith('Demo answer', $run->output['answer']);
        $this->getJson("/api/v1/runs/{$run->id}")->assertJsonPath('data.usage.demo', true)->assertJsonPath('data.usage.cost_micros', 0);
        $this->getJson('/api/v1/usage?days=7')->assertOk()->assertJsonCount(7, 'data.days')->assertJsonPath('data.totals.calls', 1)
            ->assertJsonPath('data.workflows.0.name', 'Test workflow')->assertJsonPath('data.runs.by_status.succeeded', 1);
        $this->postJson('/api/v1/ai-key/check')->assertConflict();
    }

    public function test_a_model_without_a_price_has_no_invented_cost(): void
    {
        $this->assertNull(AiGateway::cost('openai', 'something-new', 1000, 1000));
        $this->assertSame(600, AiGateway::cost('openai', 'gpt-6-luna', 1000, 1000));
    }
}

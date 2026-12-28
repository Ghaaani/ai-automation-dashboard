<?php

namespace Tests\Feature;

use App\Models\Run;
use App\Models\WorkflowHook;
use App\Support\Signature;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class HookTest extends TestCase
{
    private string $path;

    private string $secret;

    private int $workflowId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->workflowId = $this->workflow($this->signIn(), self::oneStep('text', ['text' => 'Got {{start.message}}'], '{{step.text}}'))->id;
        $hook = $this->postJson("/api/v1/workflows/{$this->workflowId}/hook")->assertCreated()->json('data');
        $this->path = (string) parse_url($hook['url'], PHP_URL_PATH);
        $this->secret = $hook['secret'];
        $this->app['auth']->forgetGuards();
    }

    private function deliver(string $body = '{"message":"Ana"}', ?string $id = 'd-1', array $change = []): TestResponse
    {
        $time = $change['time'] ?? time();

        return $this->call('POST', $change['path'] ?? $this->path, [], [], [], array_filter([
            'CONTENT_TYPE' => 'application/json',
            'HTTP_X_TIMESTAMP' => (string) $time,
            'HTTP_X_SIGNATURE' => $change['signature'] ?? Signature::make($change['secret'] ?? $this->secret, $time, $body),
            'HTTP_X_DELIVERY_ID' => $id,
        ]), $change['sent'] ?? $body);
    }

    public function test_a_signed_message_starts_a_run(): void
    {
        $id = $this->deliver()->assertAccepted()->json('data.run_id');

        $run = Run::query()->findOrFail($id);
        $this->assertSame(['webhook', ['answer' => 'Got Ana']], [$run->trigger, $run->output]);
    }

    public function test_the_same_delivery_twice_starts_one_run(): void
    {
        $first = $this->deliver()->assertAccepted()->json('data.run_id');
        $this->deliver()->assertOk()->assertJsonPath('data.run_id', $first)->assertJsonPath('data.repeated', true);
        $this->deliver(id: 'd-2')->assertAccepted();

        $this->assertDatabaseCount('runs', 2);
    }

    public function test_anything_that_does_not_match_the_signature_is_refused(): void
    {
        $this->deliver(change: ['secret' => 'whsec_wrong'])->assertUnauthorized();
        $this->deliver(change: ['sent' => '{"message":"Eve"}'])->assertUnauthorized();
        $this->deliver(change: ['signature' => 'sha256='])->assertUnauthorized();
        $this->deliver(change: ['time' => time() - 600])->assertUnauthorized()->assertJsonPath('code', 'too_old');
        $this->deliver(change: ['time' => time() + 600])->assertUnauthorized();
        $this->assertSame(
            $this->deliver(change: ['secret' => 'x'])->json(),
            $this->deliver(change: ['path' => '/api/v1/hooks/00000000-0000-4000-8000-000000000000'])->json(),
        );
        $this->assertDatabaseCount('runs', 0);
    }

    public function test_bad_content_is_explained(): void
    {
        $this->deliver(id: null)->assertUnprocessable()->assertJsonPath('code', 'no_delivery_id');
        $this->deliver('not json')->assertUnprocessable()->assertJsonPath('code', 'bad_body');
    }

    public function test_the_secret_is_encrypted_and_shown_once(): void
    {
        $raw = WorkflowHook::query()->toBase()->value('secret');
        $this->assertStringNotContainsString($this->secret, $raw);

        $user = WorkflowHook::query()->with('workflow.user')->first()->workflow->user;
        $this->signIn($user);
        $this->assertStringNotContainsString($this->secret, $this->getJson("/api/v1/workflows/{$this->workflowId}/hook")->assertOk()->getContent());
    }

    public function test_a_new_secret_replaces_the_old_one_and_off_means_off(): void
    {
        $user = WorkflowHook::query()->with('workflow.user')->first()->workflow->user;
        $this->signIn($user);
        $new = $this->postJson("/api/v1/workflows/{$this->workflowId}/hook")->json('data.secret');

        $this->deliver()->assertUnauthorized();
        $this->deliver(change: ['secret' => $new])->assertAccepted();

        $this->patchJson("/api/v1/workflows/{$this->workflowId}/hook", ['enabled' => false])->assertOk();
        $this->deliver(id: 'd-9', change: ['secret' => $new])->assertUnauthorized();
    }

    public function test_old_deliveries_are_forgotten(): void
    {
        $this->deliver();
        $this->travel(8)->days();
        $this->artisan('hooks:prune')->assertSuccessful();
        $this->assertDatabaseCount('hook_deliveries', 0);
    }
}

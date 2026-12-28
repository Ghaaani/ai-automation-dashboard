<?php

namespace Tests\Feature;

use App\Models\User;
use Tests\TestCase;

/** Nobody may see, change or even confirm the existence of somebody else's things. */
class IsolationTest extends TestCase
{
    public function test_everything_of_another_user_is_not_found(): void
    {
        $owner = $this->signIn();
        $prompt = $this->postJson('/api/v1/prompts', ['title' => 'Mine', 'draft_body' => 'x'])->json('data.id');
        $this->postJson("/api/v1/prompts/{$prompt}/versions")->assertCreated();
        $chat = $this->postJson('/api/v1/chats')->json('data.id');
        $workflow = $this->workflow($owner, self::oneStep('text', ['text' => 'x']));
        $run = $this->runNow($workflow);
        $connection = $this->postJson('/api/v1/connections', ['name' => 'n8n', 'url' => 'https://n8n.example.com/webhook/1'])->assertCreated()->json('data.id');

        $this->signIn(User::factory()->create());

        foreach ([
            ['GET', "prompts/{$prompt}"], ['PATCH', "prompts/{$prompt}", ['title' => 'Stolen']], ['DELETE', "prompts/{$prompt}"],
            ['POST', "prompts/{$prompt}/versions"], ['POST', "prompts/{$prompt}/versions/1/restore"],
            ['GET', "chats/{$chat}"], ['PATCH', "chats/{$chat}", ['title' => 'Stolen']], ['DELETE', "chats/{$chat}"], ['POST', "chats/{$chat}/messages", ['content' => 'hi']],
            ['GET', "workflows/{$workflow->id}"], ['PATCH', "workflows/{$workflow->id}", ['name' => 'Stolen', 'revision' => 1]], ['DELETE', "workflows/{$workflow->id}"],
            ['POST', "workflows/{$workflow->id}/duplicate"], ['GET', "workflows/{$workflow->id}/timings"], ['POST', "workflows/{$workflow->id}/runs"],
            ['GET', "workflows/{$workflow->id}/hook"], ['POST', "workflows/{$workflow->id}/hook"], ['DELETE', "workflows/{$workflow->id}/hook"],
            ['GET', "runs/{$run->id}"], ['POST', "runs/{$run->id}/cancel"], ['POST', "runs/{$run->id}/retry", ['from' => 'start']],
            ['PATCH', "connections/{$connection}", ['name' => 'Stolen']], ['DELETE', "connections/{$connection}"], ['POST', "connections/{$connection}/test"],
        ] as $try) {
            $this->json($try[0], "/api/v1/{$try[1]}", $try[2] ?? [])->assertNotFound();
        }

        foreach (['prompts', 'chats', 'workflows', 'runs', 'connections', 'notifications'] as $list) {
            $this->getJson("/api/v1/{$list}")->assertOk()->assertJsonCount(0, 'data');
        }
        $this->getJson('/api/v1/dashboard')->assertJsonPath('data.counts', ['workflows' => 0, 'prompts' => 0, 'runs' => 0]);
        $this->getJson('/api/v1/usage')->assertJsonPath('data.totals.calls', 0);
    }

    public function test_a_workflow_cannot_borrow_a_prompt_or_connection_of_somebody_else(): void
    {
        $this->signIn();
        $prompt = $this->postJson('/api/v1/prompts', ['title' => 'Mine', 'draft_body' => 'secret text'])->json('data.id');
        $this->postJson("/api/v1/prompts/{$prompt}/versions");
        $connection = $this->postJson('/api/v1/connections', ['name' => 'n8n', 'url' => 'https://n8n.example.com/webhook/1'])->json('data.id');

        $other = $this->signIn(User::factory()->create());

        foreach ([['ai', ['prompt_id' => $prompt], 'no_prompt'], ['n8n', ['connection_id' => $connection], 'no_connection']] as [$type, $config, $code]) {
            $workflow = $this->workflow($other, self::oneStep($type, $config));
            $this->postJson("/api/v1/workflows/{$workflow->id}/runs")->assertUnprocessable()->assertJsonPath('issues.0.code', $code);
        }
    }

    public function test_the_owner_cannot_be_chosen_from_outside(): void
    {
        $other = User::factory()->create();
        $me = $this->signIn();

        $this->postJson('/api/v1/prompts', ['title' => 'x', 'user_id' => $other->id, 'latest_version' => 9])->assertCreated()->assertJsonPath('data.latest_version', 0);
        $this->postJson('/api/v1/workflows', ['name' => 'x', 'user_id' => $other->id])->assertCreated();

        $this->assertSame([1, 1], [$me->prompts()->count(), $me->workflows()->count()]);
        $this->assertSame([0, 0], [$other->prompts()->count(), $other->workflows()->count()]);
    }
}

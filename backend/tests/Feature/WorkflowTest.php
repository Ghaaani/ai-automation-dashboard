<?php

namespace Tests\Feature;

use Tests\TestCase;

class WorkflowTest extends TestCase
{
    public function test_an_unfinished_workflow_can_be_saved_but_not_run(): void
    {
        $this->signIn();
        $id = $this->postJson('/api/v1/workflows', ['name' => 'New'])->assertCreated()->assertJsonPath('issues.0.code', 'only_start')->json('data.id');

        $this->postJson("/api/v1/workflows/{$id}/runs")->assertUnprocessable()->assertJsonPath('code', 'workflow_not_ready');
        $this->assertDatabaseCount('runs', 0);
    }

    public function test_a_save_from_an_old_tab_does_not_overwrite_newer_work(): void
    {
        $this->signIn();
        $id = $this->postJson('/api/v1/workflows', ['name' => 'New'])->json('data.id');

        $this->patchJson("/api/v1/workflows/{$id}", ['name' => 'Tab one', 'revision' => 1])->assertOk()->assertJsonPath('data.revision', 2);
        $this->patchJson("/api/v1/workflows/{$id}", ['name' => 'Tab two', 'revision' => 1])->assertConflict()->assertJsonPath('revision', 2);
        $this->getJson("/api/v1/workflows/{$id}")->assertJsonPath('data.name', 'Tab one');
    }

    public function test_a_graph_with_the_wrong_form_is_refused(): void
    {
        $this->signIn();
        $node = ['id' => 'start', 'type' => 'start', 'label' => '', 'position' => ['x' => 0, 'y' => 0], 'config' => ['fields' => []]];
        $save = fn (array $nodes, array $edges = []) => $this->postJson('/api/v1/workflows', ['name' => 'x', 'graph' => ['nodes' => $nodes, 'edges' => $edges]]);

        $save([$node])->assertCreated();
        $save([[...$node, 'type' => 'shell']])->assertUnprocessable();
        $save([[...$node, 'id' => 'No spaces!']])->assertUnprocessable();
        $save([$node, $node])->assertUnprocessable();
        $save([[...$node, 'config' => ['fields' => 'x']]])->assertUnprocessable();
        $save([[...$node, 'config' => ['prompt' => ['x']]]])->assertUnprocessable();
        $save([[...$node, 'config' => ['fields' => [['name' => 'a', 'value' => ['b']]]]]])->assertUnprocessable();
        $save([[...$node, 'extra' => 1]])->assertUnprocessable();
        $save([$node], [['id' => 'e', 'source' => 'start', 'target' => 'x', 'branch' => 'maybe']])->assertUnprocessable();
        $save(array_map(fn ($i) => [...$node, 'id' => "n{$i}"], range(1, 41)))->assertUnprocessable();
    }

    public function test_duplicate_makes_an_independent_copy_without_the_webhook(): void
    {
        $user = $this->signIn();
        $workflow = $this->workflow($user, self::oneStep('text', ['text' => 'x']), 'Original');
        $this->postJson("/api/v1/workflows/{$workflow->id}/hook")->assertCreated();

        $this->postJson("/api/v1/workflows/{$workflow->id}/duplicate")->assertCreated()
            ->assertJsonPath('data.name', 'Original (copy)')->assertJsonPath('data.webhook_enabled', false);
        $this->assertDatabaseCount('workflow_hooks', 1);
    }

    public function test_too_much_data_is_refused_early(): void
    {
        $this->signIn();

        $this->postJson('/api/v1/workflows', ['name' => str_repeat('x', 600 * 1024)])->assertStatus(413);
    }

    public function test_timings_give_each_step_its_place_in_time(): void
    {
        $user = $this->signIn();
        $workflow = $this->workflow($user, self::oneStep('text', ['text' => 'x']));
        $this->runNow($workflow);

        $run = $this->getJson("/api/v1/workflows/{$workflow->id}/timings")->assertOk()->assertJsonCount(1, 'data')->json('data.0');
        $this->assertSame(['start', 'step', 'result'], array_column($run['steps'], 'node_id'));
        $this->assertGreaterThanOrEqual($run['steps'][0]['to'], $run['steps'][2]['to']);
    }
}

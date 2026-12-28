<?php

namespace Tests\Feature;

use App\Enums\RunStatus;
use App\Jobs\ExecuteStep;
use App\Models\Run;
use App\Models\RunStep;
use App\Workflows\RunEngine;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class RunTest extends TestCase
{
    private const CALL = ['method' => 'GET', 'url' => 'https://api.example.com/data'];

    /** Does the queued work by hand, one step at a time. */
    private function work(int $times = 1): void
    {
        for ($i = 0; $i < $times; $i++) {
            $step = RunStep::query()->whereIn('status', ['queued', 'waiting'])->orderBy('position')->first();
            if ($step !== null) {
                app(RunEngine::class)->execute($step->id);
            }
        }
    }

    public function test_a_failed_call_is_tried_again_and_the_log_says_so(): void
    {
        $user = $this->signIn();
        Http::fakeSequence('api.example.com/*')->push('busy', 503)->push(['total' => 7]);
        $run = $this->runNow($this->workflow($user, self::oneStep('http', [...self::CALL, 'retries' => 2], '{{step.body.total}}')));

        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame(['answer' => 7], $run->output);
        $this->assertSame(2, $run->steps->firstWhere('node_id', 'step')->attempt);
        $this->assertStringContainsString('Trying again in 2 s (try 2 of 3)', $run->events->firstWhere('level', 'warning')->message);
    }

    public function test_an_error_that_will_not_go_away_is_not_tried_again(): void
    {
        $user = $this->signIn();
        Http::fake(['api.example.com/*' => Http::response('no', 404)]);
        $run = $this->runNow($this->workflow($user, self::oneStep('http', [...self::CALL, 'retries' => 3])));

        $this->assertSame(RunStatus::Failed, $run->status);
        $this->assertSame('Step: api.example.com answered with error 404.', $run->error);
        Http::assertSentCount(1);
        $this->assertDatabaseHas('notifications', ['user_id' => $user->id, 'type' => 'run_failed', 'run_id' => $run->id]);
    }

    public function test_retry_goes_on_from_the_failed_step(): void
    {
        $user = $this->signIn();
        Http::fakeSequence('api.example.com/*')->push('no', 404)->push(['total' => 7]);
        $graph = self::graph([
            ['start', 'start', ['fields' => [['name' => 'message', 'type' => 'text', 'required' => true]]]],
            ['write', 'text', ['text' => 'Dear {{start.message}}']],
            ['call', 'http', self::CALL],
            ['result', 'result', ['fields' => [['name' => 'answer', 'value' => '{{write.text}} {{call.body.total}}']]]],
        ], [['start', 'write'], ['write', 'call'], ['call', 'result']]);
        $workflow = $this->workflow($user, $graph);
        $old = $this->runNow($workflow, ['message' => 'Ana']);
        $this->assertSame(RunStatus::Failed, $old->status);

        // The workflow changes in the meantime. "From the failed step" must still use the old one.
        $workflow->update(['graph' => self::oneStep('text', ['text' => 'new'], '{{step.text}}')]);

        $new = Run::query()->with('steps')->findOrFail($this->postJson("/api/v1/runs/{$old->id}/retry", ['from' => 'failed'])->assertCreated()->json('data.id'));
        $this->assertSame(['answer' => 'Dear Ana 7'], $new->output);
        $this->assertSame(['start' => true, 'write' => true, 'call' => false, 'result' => false], $new->steps->pluck('reused', 'node_id')->all());
        $this->assertSame($old->id, $new->retry_of);

        $fresh = $this->postJson("/api/v1/runs/{$old->id}/retry", ['from' => 'start'])->assertCreated()->json('data.id');
        $this->assertSame(['answer' => 'new'], Run::query()->find($fresh)->output);
        $this->postJson("/api/v1/runs/{$new->id}/retry", ['from' => 'failed'])->assertConflict()->assertJsonPath('code', 'nothing_failed');
    }

    public function test_pressing_run_twice_starts_one_run(): void
    {
        $user = $this->signIn();
        $workflow = $this->workflow($user, self::oneStep('text', ['text' => 'x']));
        $start = fn () => $this->postJson("/api/v1/workflows/{$workflow->id}/runs", [], ['Idempotency-Key' => 'press-0001']);

        $first = $start()->assertCreated()->json('data.id');
        $this->assertSame($first, $start()->assertOk()->json('data.id'));
        $this->assertDatabaseCount('runs', 1);
    }

    public function test_the_same_job_twice_does_the_step_once(): void
    {
        $user = $this->signIn();
        Queue::fake();
        Http::fake(['api.example.com/*' => Http::response(['ok' => true])]);
        $this->runNow($this->workflow($user, self::oneStep('http', self::CALL)));
        $this->work();
        $step = RunStep::query()->where('node_id', 'step')->firstOrFail();

        app(RunEngine::class)->execute($step->id);
        app(RunEngine::class)->execute($step->id);

        Http::assertSentCount(1);
        $this->assertSame(1, $step->refresh()->attempt);
        Queue::assertPushed(ExecuteStep::class, 3); // start, step and result, each once
    }

    public function test_a_cancelled_run_stops_and_ignores_a_late_answer(): void
    {
        $user = $this->signIn();
        Queue::fake();
        $run = $this->runNow($this->workflow($user, self::oneStep('http', self::CALL)));
        $this->work();

        // The answer arrives while the user is pressing Stop.
        Http::fake(['api.example.com/*' => function () use ($run) {
            $this->postJson("/api/v1/runs/{$run->id}/cancel")->assertOk()->assertJsonPath('data.status', 'cancelled');

            return Http::response(['late' => true]);
        }]);
        $this->work();

        $run = $run->fresh('steps');
        $this->assertSame(RunStatus::Cancelled, $run->status);
        $this->assertNull($run->steps->firstWhere('node_id', 'step')->output);
        $this->assertSame(['succeeded', 'cancelled', 'cancelled'], $run->steps->map(fn ($s) => $s->status->value)->all());
        $this->postJson("/api/v1/runs/{$run->id}/cancel")->assertConflict();
        Queue::assertPushed(ExecuteStep::class, 2); // the step after it was never handed out
    }

    public function test_waiting_frees_the_worker_and_comes_back(): void
    {
        $user = $this->signIn();
        Queue::fake();
        $run = $this->runNow($this->workflow($user, self::oneStep('wait', ['seconds' => 30])));
        $this->work(2);

        $step = RunStep::query()->where('node_id', 'step')->firstOrFail();
        $this->assertSame('waiting', $step->status->value);
        Queue::assertPushed(ExecuteStep::class, fn ($job) => $job->stepId === $step->id && $job->delay !== null);

        $this->travel(31)->seconds();
        $this->work(2);
        $this->assertSame(RunStatus::Succeeded, $run->fresh()->status);
        $this->assertGreaterThanOrEqual(30000, $step->fresh()->duration_ms);
    }

    public function test_a_run_that_takes_too_long_is_ended(): void
    {
        $user = $this->signIn();
        Queue::fake();
        $run = $this->runNow($this->workflow($user, self::oneStep('text', ['text' => 'x'])));

        $this->travel(11)->minutes();
        $this->artisan('runs:sweep')->assertSuccessful();

        $run = $run->fresh('steps');
        $this->assertSame(RunStatus::TimedOut, $run->status);
        $this->assertSame(['cancelled'], $run->steps->map(fn ($s) => $s->status->value)->unique()->values()->all());
        $this->assertDatabaseHas('notifications', ['type' => 'run_failed', 'run_id' => $run->id]);
    }

    public function test_a_step_whose_worker_disappeared_is_found_when_somebody_looks(): void
    {
        $user = $this->signIn();
        Queue::fake();
        $run = $this->runNow($this->workflow($user, self::oneStep('text', ['text' => 'x'])));
        $this->work();
        RunStep::query()->where('node_id', 'step')->update(['status' => 'running', 'attempt' => 1, 'started_at' => now()]);

        $this->travel(4)->minutes();
        $this->getJson("/api/v1/runs/{$run->id}")->assertOk()->assertJsonPath('data.status', 'failed')->assertJsonPath('data.error_node', 'step');
    }

    public function test_only_a_few_runs_at_the_same_time(): void
    {
        $user = $this->signIn();
        Queue::fake();
        $workflow = $this->workflow($user, self::oneStep('text', ['text' => 'x']));
        for ($i = 0; $i < 5; $i++) {
            $this->runNow($workflow);
        }

        $this->postJson("/api/v1/workflows/{$workflow->id}/runs")->assertTooManyRequests()->assertJsonPath('code', 'too_many_runs');
        $this->deleteJson("/api/v1/workflows/{$workflow->id}")->assertConflict();
    }

    public function test_input_is_checked_against_the_start_step(): void
    {
        $user = $this->signIn();
        $workflow = $this->workflow($user, self::graph([
            ['start', 'start', ['fields' => [
                ['name' => 'email', 'type' => 'text', 'required' => true], ['name' => 'amount', 'type' => 'number', 'required' => false], ['name' => 'vip', 'type' => 'boolean', 'required' => false],
            ]]],
            ['result', 'result', ['fields' => [['name' => 'vip', 'value' => '{{start.vip}}']]]],
        ], [['start', 'result']]));
        $start = fn (array $input) => $this->postJson("/api/v1/workflows/{$workflow->id}/runs", ['input' => $input]);

        $start([])->assertUnprocessable()->assertJsonPath('errors', ['input.email' => ['Fill in email.']]);
        $start(['email' => 'a', 'amount' => 'many'])->assertUnprocessable()->assertJsonStructure(['errors' => ['input.amount']]);
        $id = $start(['email' => 'a', 'amount' => '5', 'vip' => 'true', 'extra' => 'x'])->assertCreated()->json('data.id');
        $this->assertSame(['email' => 'a', 'amount' => 5, 'vip' => true], collect(Run::find($id)->input)->sortKeysUsing(fn ($a, $b) => array_search($a, ['email', 'amount', 'vip']) <=> array_search($b, ['email', 'amount', 'vip']))->all());
        $this->assertSame(['vip' => true], Run::find($id)->output);
    }

    public function test_an_empty_place_is_a_warning_and_not_a_failure(): void
    {
        $user = $this->signIn();
        Http::fake(['api.example.com/*' => Http::response(['total' => 7])]);
        $run = $this->runNow($this->workflow($user, self::oneStep('http', self::CALL, 'Sum: {{step.body.sum}}')));

        $this->assertSame(['answer' => 'Sum: '], $run->output);
        $this->assertStringContainsString('{{step.body.sum}} had no value', $run->events->firstWhere('level', 'warning')->message);
    }

    public function test_a_huge_answer_is_cut_before_it_is_saved(): void
    {
        $user = $this->signIn();
        Http::fake(['api.example.com/*' => Http::response(str_repeat('é', 60000))]);
        $run = $this->runNow($this->workflow($user, self::oneStep('http', self::CALL)));

        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertStringEndsWith('(cut, it was too long)', $run->steps->firstWhere('node_id', 'step')->output['body']);
    }

    public function test_the_list_can_be_filtered(): void
    {
        $user = $this->signIn();
        Http::fake(['api.example.com/*' => Http::response('no', 404)]);
        $this->runNow($this->workflow($user, self::oneStep('text', ['text' => 'x']), 'Works'));
        $this->runNow($this->workflow($user, self::oneStep('http', self::CALL), 'Breaks'));

        $names = fn (string $query) => $this->getJson("/api/v1/runs?{$query}")->assertOk()->json('data.*.workflow.name');

        $this->assertSame(['Breaks'], $names('status=problem'));
        $this->assertSame(['Works'], $names('status=succeeded&trigger=manual'));
        $this->assertSame(['Breaks'], $names('q=404'));
        $this->assertSame([], $names('to=2020-01-01'));
        $this->assertSame([], $names('status=active'));
        $this->getJson('/api/v1/runs?status=strange')->assertUnprocessable();

        $this->getJson('/api/v1/dashboard')->assertJsonCount(1, 'data.problems')->assertJsonPath('data.week.6.failed', 1)->assertJsonPath('data.week.6.succeeded', 1);
    }

    public function test_notify_me_writes_one_notification(): void
    {
        $user = $this->signIn();
        $this->patchJson('/api/v1/me', ['settings' => ['notify_on_success' => false]]);
        $this->runNow($this->workflow($user->refresh(), self::oneStep('notify', ['title' => 'Hello {{start.message}}', 'message' => 'Body'])), ['message' => 'Ana']);

        $this->getJson('/api/v1/notifications')->assertJsonPath('unread', 1)->assertJsonPath('data.0.title', 'Hello Ana');
        $this->postJson('/api/v1/notifications/read')->assertJsonPath('unread', 0);
    }
}

<?php

namespace App\Workflows;

use App\Enums\RunStatus;
use App\Enums\StepStatus;
use App\Jobs\ExecuteStep;
use App\Models\Run;
use App\Models\RunStep;
use App\Services\Notifier;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Moves a run forward.
 *
 * advance() looks at the finished steps, decides which steps may start now and hands each one to the queue.
 * execute() does one step and calls advance() again. Every step is its own short job, so a stopped worker
 * loses one step at most, branches can run side by side, and a run can be cancelled between steps.
 *
 * Rule for joining lines: a step waits until every line into it is settled, and runs when at least one
 * of them is live. If none is live, it is skipped, and so is everything only it leads to.
 */
class RunEngine
{
    public function __construct(private readonly Notifier $notifier) {}

    public function advance(string $runId): void
    {
        $finished = DB::transaction(function () use ($runId): ?Run {
            // The lock makes two workers that finish at the same moment take turns here.
            $run = Run::query()->lockForUpdate()->find($runId);

            if ($run === null || $run->status->isFinished()) {
                return null;
            }

            if ($run->deadline_at !== null && $run->deadline_at->isPast()) {
                return $this->finish($run, RunStatus::TimedOut, 'The run was stopped because it took longer than '.$this->limitText().'.');
            }

            $steps = $run->steps()->get()->keyBy('node_id');
            $failed = $steps->first(fn (RunStep $s) => $s->status === StepStatus::Failed);

            if ($failed !== null) {
                return $this->finish($run, RunStatus::Failed, "{$failed->label}: {$failed->error}", $failed->node_id);
            }

            $graph = new Graph($run->graph);

            // Steps are stored in running order, so one pass settles every skip that follows from another.
            foreach ($steps as $step) {
                if ($step->status !== StepStatus::Pending) {
                    continue;
                }

                $live = 0;
                $open = 0;
                foreach ($graph->into($step->node_id) as $edge) {
                    match ($this->lineState($edge, $steps->get($edge['source']))) {
                        'live' => $live++,
                        'open' => $open++,
                        default => null,
                    };
                }

                if ($open > 0) {
                    continue;
                }

                if ($live > 0 || $step->type === 'start') {
                    $step->forceFill(['status' => StepStatus::Queued])->save();
                    ExecuteStep::dispatch($step->id)->afterCommit();
                } else {
                    $step->forceFill(['status' => StepStatus::Skipped, 'finished_at' => now()])->save();
                    $run->log('info', "Skipped “{$step->label}”, its path was not taken.", $step->node_id);
                }
            }

            if ($steps->every(fn (RunStep $s) => $s->status->isFinished())) {
                return $this->finish($run, RunStatus::Succeeded);
            }

            return null;
        });

        if ($finished !== null) {
            $this->notifier->runFinished($finished);
        }
    }

    public function execute(int $stepId): void
    {
        // Claim the step. If the queue hands out the same job twice, only one of them gets past this line.
        $claimed = RunStep::query()->whereKey($stepId)
            ->whereIn('status', [StepStatus::Queued->value, StepStatus::Waiting->value])
            ->update(['status' => StepStatus::Running->value, 'attempt' => DB::raw('attempt + 1')]);

        if ($claimed === 0) {
            return;
        }

        $step = RunStep::query()->with('run.user')->findOrFail($stepId);
        $run = $step->run;

        if ($run->status->isFinished()) {
            $this->settle($step, StepStatus::Cancelled);

            return;
        }

        if ($run->status === RunStatus::Queued) {
            Run::query()->whereKey($run->id)->where('status', RunStatus::Queued->value)->update(['status' => RunStatus::Running->value]);
        }
        if ($step->started_at === null) {
            $step->forceFill(['started_at' => now()])->save();
        }

        $graph = new Graph($run->graph);
        $values = $this->valuesFor($run);
        $context = new StepContext($run, $step, $run->user, $graph->config($step->node_id), new Template($values), $values);

        try {
            $result = $this->handler($step->type)->run($context);
        } catch (StepFailure $e) {
            $this->handleFailure($run, $step, $e, (int) ($context->config['retries'] ?? 0));
            $this->advance($run->id);

            return;
        } catch (Throwable $e) {
            report($e);
            $this->handleFailure($run, $step, new StepFailure('Something went wrong on our side. The details are in the server log.'), 0);
            $this->advance($run->id);

            return;
        }

        if ($result->waitSeconds !== null) {
            $until = now()->addSeconds($result->waitSeconds);
            if ($this->update($step, ['status' => StepStatus::Waiting->value, 'available_at' => $until->format('Y-m-d H:i:s.v'), 'attempt' => 0])) {
                $run->log('info', "“{$step->label}” waits {$result->waitSeconds} s.", $step->node_id);
                ExecuteStep::dispatch($step->id)->delay($until);
            }

            return;
        }

        foreach (array_unique($context->template->missing) as $place) {
            $run->log('warning', "{{{$place}}} had no value, so it was left empty.", $step->node_id);
        }

        if ($this->settle($step, StepStatus::Succeeded, ['input' => $result->input, 'output' => $result->output])) {
            $run->log('info', "“{$step->label}” is done.".($result->note ? " {$result->note}." : ''), $step->node_id);
        }

        $this->advance($run->id);
    }

    public function cancel(Run $run): bool
    {
        return DB::transaction(function () use ($run) {
            $fresh = Run::query()->lockForUpdate()->findOrFail($run->id);

            if ($fresh->status->isFinished()) {
                return false;
            }

            $this->finish($fresh, RunStatus::Cancelled, 'You stopped this run.');

            return true;
        });
    }

    /** Ends runs that nobody will finish: past their deadline, or with a step whose worker disappeared. */
    public function sweep(?string $runId = null): int
    {
        $count = 0;
        $stale = now()->subSeconds((int) config('dashboard.runs.step_stale_seconds'));

        $lost = RunStep::query()->with('run')
            ->where('status', StepStatus::Running->value)
            ->where('started_at', '<', $stale)
            ->when($runId, fn ($q) => $q->where('run_id', $runId))
            ->whereHas('run', fn ($q) => $q->whereIn('status', RunStatus::active()))
            ->get();

        foreach ($lost as $step) {
            // A retried step keeps its first start time, so look at the last thing that happened as well.
            $last = $step->run->events()->reorder()->where('node_id', $step->node_id)->max('created_at');
            if ($last !== null && now()->parse($last)->isAfter($stale)) {
                continue;
            }
            if ($this->settle($step, StepStatus::Failed, ['error' => 'The worker stopped in the middle of this step. It may or may not have finished its work.'])) {
                $this->advance($step->run_id);
                $count++;
            }
        }

        $late = Run::query()->whereIn('status', RunStatus::active())->where('deadline_at', '<', now())
            ->when($runId, fn ($q) => $q->whereKey($runId))->pluck('id');

        foreach ($late as $id) {
            $this->advance($id);
            $count++;
        }

        return $count;
    }

    /** @param array{source: string, branch: ?string} $edge */
    private function lineState(array $edge, ?RunStep $source): string
    {
        return match ($source?->status) {
            StepStatus::Succeeded => $edge['branch'] === null || $edge['branch'] === (($source->output['answer'] ?? false) ? 'yes' : 'no') ? 'live' : 'dead',
            StepStatus::Skipped, StepStatus::Cancelled, StepStatus::Failed, null => 'dead',
            default => 'open',
        };
    }

    private function handleFailure(Run $run, RunStep $step, StepFailure $failure, int $retries): void
    {
        $retries = min(max($retries, 0), 3);

        if ($failure->retryable && $step->attempt <= $retries) {
            $wait = min($failure->retryAfter ?? 2 ** $step->attempt, 60);
            $until = now()->addSeconds($wait);

            if ($this->update($step, ['status' => StepStatus::Queued->value, 'error' => $failure->getMessage()])) {
                $run->log('warning', "“{$step->label}” did not work: {$failure->getMessage()} Trying again in {$wait} s (try ".($step->attempt + 1).' of '.($retries + 1).').', $step->node_id);
                ExecuteStep::dispatch($step->id)->delay($until);
            }

            return;
        }

        if ($this->settle($step, StepStatus::Failed, ['error' => $failure->getMessage()])) {
            $run->log('error', "“{$step->label}” failed: {$failure->getMessage()}", $step->node_id);
        }
    }

    /**
     * Writes the end of a step, but only if it is still running. When the run was cancelled in the meantime,
     * a late answer changes nothing.
     *
     * @param  array<string, mixed>  $values
     */
    private function settle(RunStep $step, StepStatus $status, array $values = []): bool
    {
        $now = now();
        foreach (['input', 'output'] as $key) {
            if (isset($values[$key])) {
                $values[$key] = $this->fit($values[$key]);
            }
        }

        return $this->update($step, [
            'status' => $status->value,
            'finished_at' => $now->format('Y-m-d H:i:s.v'),
            'duration_ms' => $step->started_at ? (int) $step->started_at->diffInMilliseconds($now, true) : 0,
            'error' => $status === StepStatus::Succeeded ? null : $step->error,
            ...$values,
        ]);
    }

    /** @param array<string, mixed> $values */
    private function update(RunStep $step, array $values): bool
    {
        return RunStep::query()->whereKey($step->id)->where('status', StepStatus::Running->value)->update($values) === 1;
    }

    /** Must be called while the run is locked. */
    private function finish(Run $run, RunStatus $status, ?string $error = null, ?string $errorNode = null): Run
    {
        $now = now();
        $output = null;

        if ($status === RunStatus::Succeeded) {
            $output = [];
            foreach ($run->steps()->where('type', 'result')->where('status', StepStatus::Succeeded->value)->get() as $step) {
                $output = [...$output, ...($step->output ?? [])];
            }
        }

        $run->steps()->whereIn('status', StepStatus::open())->update([
            'status' => StepStatus::Cancelled->value,
            'finished_at' => $now->format('Y-m-d H:i:s.v'),
        ]);

        $run->forceFill([
            'status' => $status,
            'output' => $output,
            'error' => $error === null ? null : mb_strimwidth($error, 0, 490, '…'),
            'error_node' => $errorNode,
            'finished_at' => $now,
            'duration_ms' => (int) $run->started_at->diffInMilliseconds($now, true),
        ])->save();

        $run->log($status === RunStatus::Succeeded ? 'info' : ($status === RunStatus::Cancelled ? 'warning' : 'error'), match ($status) {
            RunStatus::Succeeded => 'Run finished.',
            RunStatus::Cancelled => 'Run stopped by you.',
            RunStatus::TimedOut => (string) $error,
            default => 'Run failed.',
        });

        return $run;
    }

    /** @return array<string, mixed> */
    private function valuesFor(Run $run): array
    {
        $values = [];
        foreach ($run->steps()->get() as $step) {
            // A skipped step has no answers. Its places become empty, without a warning.
            $values[$step->node_id] = match ($step->status) {
                StepStatus::Succeeded => $step->output ?? [],
                StepStatus::Skipped => new SkippedValues,
                default => null,
            };
        }

        return $values;
    }

    /**
     * Keeps one step from filling the database.
     *
     * @param  array<string, mixed>  $value
     */
    private function fit(array $value): string
    {
        $json = (string) json_encode((object) $value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        $max = (int) config('dashboard.runs.max_payload_bytes');

        if (strlen($json) <= $max) {
            return $json;
        }

        $share = intdiv($max, max(count($value), 1) * 2);
        $cut = array_map(fn ($v) => mb_strcut(Template::toText($v), 0, $share).'… (cut, it was too long)', $value);

        return (string) json_encode($cut, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    }

    private function handler(string $type): Nodes\StepHandler
    {
        return app(match (NodeType::from($type)) {
            NodeType::Ai => Nodes\AiStep::class,
            NodeType::Condition => Nodes\ConditionStep::class,
            NodeType::Http => Nodes\HttpStep::class,
            NodeType::N8n => Nodes\N8nStep::class,
            default => Nodes\SimpleSteps::class,
        });
    }

    private function limitText(): string
    {
        $seconds = (int) config('dashboard.runs.deadline_seconds');

        return $seconds >= 120 ? intdiv($seconds, 60).' minutes' : "{$seconds} seconds";
    }
}

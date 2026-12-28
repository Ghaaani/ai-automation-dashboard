<?php

namespace App\Workflows;

use App\Enums\RunStatus;
use App\Enums\StepStatus;
use App\Models\Run;
use App\Models\RunStep;
use App\Models\User;
use App\Models\Workflow;
use App\Support\ApiProblem;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

class RunStarter
{
    public function __construct(private readonly GraphValidator $validator, private readonly RunEngine $engine) {}

    /**
     * @param  array<string, mixed>  $input
     * @return array{run: Run, created: bool}
     */
    public function start(Workflow $workflow, array $input, string $trigger, ?string $key = null): array
    {
        return $this->once($workflow->user, $key, function () use ($workflow, $input, $trigger, $key) {
            $this->checkGraph($workflow->graph, $workflow->user);

            return $this->create($workflow, $workflow->graph, $workflow->revision, $this->readInput($workflow->graph, $input), $trigger, $key);
        });
    }

    /**
     * "failed": same graph and input as the old run, and steps that already worked are not done again.
     * "start": everything again, with the workflow as it is now.
     *
     * @return array{run: Run, created: bool}
     */
    public function retry(Run $old, string $from, ?string $key = null): array
    {
        if (! $old->status->isFinished()) {
            throw new ApiProblem('This run is still going. Stop it first.', 409, 'still_running');
        }

        return $this->once($old->user, $key, function () use ($old, $from, $key) {
            if ($from === 'start') {
                $this->checkGraph($old->workflow->graph, $old->user);

                return $this->create($old->workflow, $old->workflow->graph, $old->workflow->revision, $this->readInput($old->workflow->graph, $old->input), 'retry', $key, $old);
            }

            if ($old->status === RunStatus::Succeeded) {
                throw new ApiProblem('This run finished well, so there is no failed step to go on from.', 409, 'nothing_failed');
            }

            // The prompt or connection a step uses may be gone by now.
            $this->checkGraph($old->graph, $old->user);

            return $this->create($old->workflow, $old->graph, $old->revision, $old->input, 'retry', $key, $old, reuse: true);
        });
    }

    /** @param  callable(): Run  $make */
    private function once(User $user, ?string $key, callable $make): array
    {
        if ($key !== null && $known = $user->runs()->where('idempotency_key', $key)->first()) {
            return ['run' => $known, 'created' => false];
        }

        try {
            return ['run' => $make(), 'created' => true];
        } catch (UniqueConstraintViolationException) {
            // Two equal requests arrived together and the other one was first.
            return ['run' => $user->runs()->where('idempotency_key', $key)->firstOrFail(), 'created' => false];
        }
    }

    /** @param array<string, mixed> $graph */
    private function checkGraph(array $graph, User $user): void
    {
        $issues = $this->validator->check($graph, GraphValidator::ownedBy($user));

        if (GraphValidator::blocks($issues)) {
            $first = collect($issues)->firstWhere('level', 'error');

            throw new ApiProblem('This workflow cannot run yet. '.$first['message'], 422, 'workflow_not_ready', ['issues' => $issues]);
        }
    }

    /**
     * Checks what was typed or sent against the fields of the Start step. Unknown fields are left out.
     *
     * @param  array<string, mixed>  $graph
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    private function readInput(array $graph, array $input): array
    {
        $start = collect($graph['nodes'])->firstWhere('type', 'start');
        $clean = [];
        $errors = [];

        foreach ($start['config']['fields'] ?? [] as $field) {
            $name = $field['name'];
            $value = $input[$name] ?? null;

            if ($value === null || $value === '') {
                if ($field['required'] ?? false) {
                    $errors["input.{$name}"] = ["Fill in {$name}."];
                }
                $clean[$name] = null;

                continue;
            }

            $clean[$name] = match ($field['type'] ?? 'text') {
                'number' => is_numeric($value) ? $value + 0 : null,
                'boolean' => filter_var($value, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE),
                default => is_scalar($value) ? (string) $value : json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            };

            if ($clean[$name] === null) {
                $errors["input.{$name}"] = ["{$name} should be a ".($field['type'] === 'number' ? 'number' : 'yes or no').'.'];
            }
        }

        if ($errors !== []) {
            throw new ApiProblem(reset($errors)[0], 422, 'bad_input', ['errors' => $errors]);
        }

        if (strlen((string) json_encode($clean)) > config('dashboard.runs.max_payload_bytes')) {
            throw new ApiProblem('The input is too big. The limit is 64 KB.', 413, 'too_big');
        }

        return $clean;
    }

    /**
     * @param  array<string, mixed>  $graph
     * @param  array<string, mixed>  $input
     */
    private function create(Workflow $workflow, array $graph, int $revision, array $input, string $trigger, ?string $key, ?Run $old = null, bool $reuse = false): Run
    {
        $run = DB::transaction(function () use ($workflow, $graph, $revision, $input, $trigger, $key, $old, $reuse) {
            // Lock the user's row, so that two starts at once cannot both slip under the limit.
            $user = User::query()->lockForUpdate()->findOrFail($workflow->user_id);
            $max = (int) config('dashboard.runs.max_active_per_user');

            if ($user->runs()->whereIn('status', RunStatus::active())->count() >= $max) {
                throw new ApiProblem("You already have {$max} runs going. Wait for one to finish, or stop one.", 429, 'too_many_runs');
            }

            $now = now();
            $run = new Run([
                'user_id' => $user->id,
                'workflow_id' => $workflow->id,
                'retry_of' => $old?->id,
                'trigger' => $trigger,
                'status' => RunStatus::Queued,
                'revision' => $revision,
                'graph' => $graph,
                'input' => $input,
                'idempotency_key' => $key,
                'started_at' => $now,
                'deadline_at' => $now->copy()->addSeconds((int) config('dashboard.runs.deadline_seconds')),
            ]);
            $run->save();

            $kept = $reuse ? $old->steps()->where('status', StepStatus::Succeeded->value)->get()->keyBy('node_id') : collect();
            $view = new Graph($graph);

            foreach ($view->order() as $position => $id) {
                /** @var RunStep|null $before */
                $before = $kept->get($id);
                RunStep::query()->create([
                    'run_id' => $run->id,
                    'node_id' => $id,
                    'position' => $position,
                    'type' => $view->nodes[$id]['type'],
                    'label' => mb_substr($view->label($id), 0, 80),
                    'status' => $before ? StepStatus::Succeeded : StepStatus::Pending,
                    'reused' => $before !== null,
                    'input' => $before?->input,
                    'output' => $before?->output,
                    'started_at' => $before ? $now : null,
                    'finished_at' => $before ? $now : null,
                    'duration_ms' => $before ? 0 : null,
                ]);
            }

            $run->log('info', match (true) {
                $reuse => "Run started again from the step that failed. {$kept->count()} finished steps are kept.",
                $trigger === 'webhook' => 'Run started by a webhook.',
                $trigger === 'retry' => 'Run started again from the beginning.',
                default => 'Run started by you.',
            });

            return $run;
        });

        $this->engine->advance($run->id);

        return $run->refresh();
    }
}

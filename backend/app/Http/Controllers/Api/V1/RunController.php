<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\RunStatus;
use App\Http\Controllers\Controller;
use App\Http\Resources\RunResource;
use App\Models\Run;
use App\Support\ApiProblem;
use App\Support\Like;
use App\Workflows\RunEngine;
use App\Workflows\RunStarter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Validation\Rule;

class RunController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $filter = $request->validate([
            'status' => ['nullable', Rule::in(['active', 'problem', ...array_column(RunStatus::cases(), 'value')])],
            'trigger' => ['nullable', Rule::in(['manual', 'webhook', 'retry'])],
            'workflow' => ['nullable', 'integer'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'q' => ['nullable', 'string', 'max:100'],
        ]);

        $statuses = match ($filter['status'] ?? null) {
            null => null,
            'active' => RunStatus::active(),
            'problem' => [RunStatus::Failed->value, RunStatus::TimedOut->value],
            default => [$filter['status']],
        };

        return RunResource::collection($request->user()->runs()->with('workflow')
            ->when($statuses, fn ($query, $s) => $query->whereIn('status', $s))
            ->when($filter['trigger'] ?? null, fn ($query, $t) => $query->where('trigger', $t))
            ->when($filter['workflow'] ?? null, fn ($query, $id) => $query->where('workflow_id', $id))
            ->when($filter['from'] ?? null, fn ($query, $d) => $query->where('created_at', '>=', "{$d} 00:00:00"))
            ->when($filter['to'] ?? null, fn ($query, $d) => $query->where('created_at', '<=', "{$d} 23:59:59"))
            ->when($filter['q'] ?? null, fn ($query, $q) => $query->where(fn ($w) => $w
                ->whereRaw(...Like::contains('error', $q))
                ->orWhereHas('workflow', fn ($f) => $f->whereRaw(...Like::contains('name', $q)))))
            ->orderByDesc('created_at')->orderByDesc('id')->paginate(25));
    }

    public function show(Request $request, string $run, RunEngine $engine): RunResource
    {
        $model = $this->find($request, $run);

        // Even when no scheduler is running, a stuck run ends as soon as somebody looks at it.
        if (! $model->status->isFinished() && $engine->sweep($model->id) > 0) {
            $model->refresh();
        }

        return new RunResource($model->load(['workflow', 'steps', 'events', 'usage']));
    }

    public function cancel(Request $request, string $run, RunEngine $engine): RunResource
    {
        $model = $this->find($request, $run);

        if (! $engine->cancel($model)) {
            throw new ApiProblem('This run has already ended.', 409, 'already_ended');
        }

        return new RunResource($model->refresh()->load(['workflow', 'steps', 'events', 'usage']));
    }

    public function retry(Request $request, string $run, RunStarter $starter): JsonResponse
    {
        $data = $request->validate(['from' => ['required', Rule::in(['failed', 'start'])]]);

        ['run' => $new, 'created' => $created] = $starter->retry($this->find($request, $run), $data['from'], $this->idempotencyKey($request));

        return (new RunResource($new->load(['steps', 'workflow'])))->response()->setStatusCode($created ? 201 : 200);
    }

    private function find(Request $request, string $id): Run
    {
        return $request->user()->runs()->findOrFail($id);
    }
}

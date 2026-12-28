<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\WorkflowRequest;
use App\Http\Resources\RunResource;
use App\Http\Resources\WorkflowResource;
use App\Models\Workflow;
use App\Support\ApiProblem;
use App\Support\Like;
use App\Workflows\GraphValidator;
use App\Workflows\RunStarter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\Response;

class WorkflowController extends Controller
{
    private const EMPTY_GRAPH = [
        'nodes' => [['id' => 'start', 'type' => 'start', 'label' => 'Start', 'position' => ['x' => 0, 'y' => 0], 'config' => ['fields' => []]]],
        'edges' => [],
    ];

    public function index(Request $request): AnonymousResourceCollection
    {
        $filter = $request->validate(['q' => ['nullable', 'string', 'max:100']]);

        return WorkflowResource::collection($request->user()->workflows()
            ->with(['latestRun', 'hook'])->withCount('runs')
            ->when($filter['q'] ?? null, fn ($query, $q) => $query->whereRaw(...Like::contains('name', $q)))
            ->orderByDesc('updated_at')->orderByDesc('id')->paginate(24));
    }

    public function store(WorkflowRequest $request): JsonResponse
    {
        $workflow = $request->user()->workflows()->create([
            'graph' => self::EMPTY_GRAPH,
            ...$request->safe()->only(['name', 'description', 'graph']),
        ]);

        return $this->full($request, $workflow, 201);
    }

    public function show(Request $request, int $workflow): JsonResponse
    {
        return $this->full($request, $this->find($request, $workflow));
    }

    /** Saves only when nobody else saved in between, for example in another tab. */
    public function update(WorkflowRequest $request, int $workflow): JsonResponse
    {
        $model = $this->find($request, $workflow);
        $revision = (int) $request->validated('revision');

        $model->fill($request->safe()->only(['name', 'description', 'graph']));
        $changes = [...$model->getDirty(), 'revision' => $revision + 1, 'updated_at' => now()];
        $saved = Workflow::query()->whereKey($model->id)->where('revision', $revision)->update($changes);

        if ($saved === 0) {
            throw new ApiProblem('This workflow was changed somewhere else. Load the newer one, or keep a copy of yours.', 409, 'changed_elsewhere', [
                'revision' => (int) $model->newQuery()->whereKey($model->id)->value('revision'),
            ]);
        }

        return $this->full($request, $model->refresh());
    }

    public function destroy(Request $request, int $workflow): Response
    {
        $model = $this->find($request, $workflow);

        if ($model->runs()->whereIn('status', ['queued', 'running'])->exists()) {
            throw new ApiProblem('A run of this workflow is still going. Stop it first.', 409, 'still_running');
        }

        $model->delete();

        return response()->noContent();
    }

    public function duplicate(Request $request, int $workflow): JsonResponse
    {
        $model = $this->find($request, $workflow);
        $copy = $request->user()->workflows()->create([
            'name' => mb_substr($model->name, 0, 112).' (copy)',
            'description' => $model->description,
            'graph' => $model->graph,
        ]);

        return $this->full($request, $copy, 201);
    }

    public function run(Request $request, int $workflow, RunStarter $starter): JsonResponse
    {
        $data = $request->validate(['input' => ['sometimes', 'array', 'max:20']]);
        $key = $this->idempotencyKey($request);

        ['run' => $run, 'created' => $created] = $starter->start($this->find($request, $workflow), $data['input'] ?? [], 'manual', $key);

        return (new RunResource($run->load(['steps', 'workflow'])))->response()->setStatusCode($created ? 201 : 200);
    }

    /** How long each step took in the last runs, for the comparison chart. */
    public function timings(Request $request, int $workflow): JsonResponse
    {
        $runs = $this->find($request, $workflow)->runs()->with('steps')
            ->whereNotNull('finished_at')->latest('created_at')->limit(20)->get();

        return response()->json(['data' => $runs->map(fn ($run) => [
            'id' => $run->id,
            'status' => $run->status->value,
            'created_at' => $run->created_at->toIso8601String(),
            'duration_ms' => $run->duration_ms,
            'steps' => $run->steps->filter(fn ($s) => $s->started_at !== null && ! $s->reused)->map(fn ($s) => [
                'node_id' => $s->node_id,
                'label' => $s->label,
                'status' => $s->status->value,
                'from' => max(0, (int) $run->started_at->diffInMilliseconds($s->started_at)),
                'to' => max(0, (int) $run->started_at->diffInMilliseconds($s->finished_at ?? $run->finished_at)),
            ])->values(),
        ])]);
    }

    private function find(Request $request, int $id): Workflow
    {
        return $request->user()->workflows()->findOrFail($id);
    }

    private function full(Request $request, Workflow $workflow, int $status = 200): JsonResponse
    {
        $workflow->load(['latestRun', 'hook'])->loadCount('runs');

        return (new WorkflowResource($workflow))->additional(['issues' => app(GraphValidator::class)
            ->check($workflow->graph, GraphValidator::ownedBy($request->user()))])->response()->setStatusCode($status);
    }
}

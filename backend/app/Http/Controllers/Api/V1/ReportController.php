<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\RunStatus;
use App\Http\Controllers\Controller;
use App\Http\Resources\RunResource;
use App\Models\User;
use App\Models\Workflow;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;

class ReportController extends Controller
{
    public function dashboard(Request $request): JsonResponse
    {
        $user = $request->user();
        $since = now()->subDays(6)->startOfDay();

        return response()->json(['data' => [
            'lines' => $this->lines($user),
            'active' => RunResource::collection($user->runs()->with('workflow')->whereIn('status', RunStatus::active())->latest('created_at')->limit(5)->get()),
            'recent' => RunResource::collection($user->runs()->with('workflow')->latest('created_at')->limit(8)->get()),
            'problems' => RunResource::collection($user->runs()->with('workflow')
                ->whereIn('status', [RunStatus::Failed->value, RunStatus::TimedOut->value])
                // A failed run that was started again is dealt with.
                ->whereNotIn('id', $user->runs()->whereNotNull('retry_of')->select('retry_of'))
                ->where('created_at', '>=', $since)->latest('created_at')->limit(5)->get()),
            'week' => $this->runsByDay($user, $since),
            'counts' => [
                'workflows' => $user->workflows()->count(),
                'prompts' => $user->prompts()->count(),
                'runs' => $user->runs()->count(),
            ],
        ]]);
    }

    public function usage(Request $request): JsonResponse
    {
        $data = $request->validate(['days' => ['sometimes', 'integer', Rule::in([7, 30, 90])]]);
        $user = $request->user();
        $since = now()->subDays((int) ($data['days'] ?? 30) - 1)->startOfDay();
        $usage = fn () => $user->usage()->where('usage_records.created_at', '>=', $since);
        $sums = 'count(*) as calls, coalesce(sum(input_tokens),0) as input_tokens, coalesce(sum(output_tokens),0) as output_tokens, coalesce(sum(cost_micros),0) as cost_micros, sum(case when cost_micros is null then 1 else 0 end) as unpriced';

        $runs = $user->runs()->where('created_at', '>=', $since)->whereNotNull('finished_at')
            ->selectRaw('status, count(*) as n')->groupBy('status')->pluck('n', 'status');

        $number = fn ($row) => collect($row->getAttributes())->map(fn ($v, $k) => in_array($k, ['calls', 'input_tokens', 'output_tokens', 'cost_micros', 'unpriced'], true) ? (int) $v : $v);

        return response()->json(['data' => [
            'from' => $since->toDateString(),
            'totals' => $number($usage()->selectRaw($sums)->first()),
            'days' => $this->fillDays($since, $usage()->selectRaw("date(created_at) as day, {$sums}")->groupBy('day')->get()->map($number)->keyBy('day'),
                ['calls' => 0, 'input_tokens' => 0, 'output_tokens' => 0, 'cost_micros' => 0, 'unpriced' => 0]),
            'models' => $usage()->selectRaw("provider, model, {$sums}")->groupBy('provider', 'model')->orderByRaw('sum(input_tokens + output_tokens) desc')->get()->map($number),
            'sources' => $usage()->selectRaw("source, {$sums}")->groupBy('source')->orderByRaw('sum(input_tokens + output_tokens) desc')->get()->map($number),
            'workflows' => $usage()->join('runs', 'runs.id', '=', 'usage_records.run_id')->join('workflows', 'workflows.id', '=', 'runs.workflow_id')
                ->selectRaw("workflows.id, workflows.name, {$sums}")->groupBy('workflows.id', 'workflows.name')
                ->orderByRaw('sum(input_tokens + output_tokens) desc')->limit(8)->get()->map($number),
            'runs' => [
                'by_status' => $runs,
                'by_day' => $this->runsByDay($user, $since),
                'median_ms' => $this->median($user, $since),
            ],
        ]]);
    }

    /** Each workflow drawn as a line, with the state its steps had in the last run. */
    private function lines(User $user): Collection
    {
        return $user->workflows()->with(['latestRun.steps'])->orderByDesc('updated_at')->orderByDesc('id')->limit(6)->get()
            ->map(fn (Workflow $w) => [
                'id' => $w->id,
                'name' => $w->name,
                'graph' => $w->latestRun->graph ?? $w->graph,
                'run' => $w->latestRun === null ? null : [
                    'id' => $w->latestRun->id,
                    'status' => $w->latestRun->status->value,
                    'created_at' => $w->latestRun->created_at->toIso8601String(),
                    'duration_ms' => $w->latestRun->duration_ms,
                    'steps' => $w->latestRun->steps->mapWithKeys(fn ($s) => [$s->node_id => $s->status->value]),
                ],
            ]);
    }

    /** @return list<array<string, mixed>> */
    private function runsByDay(User $user, Carbon $since): array
    {
        $rows = $user->runs()->where('created_at', '>=', $since)
            ->selectRaw("date(created_at) as day, sum(case when status = 'succeeded' then 1 else 0 end) as succeeded, sum(case when status in ('failed','timed_out') then 1 else 0 end) as failed, sum(case when status = 'cancelled' then 1 else 0 end) as cancelled")
            ->groupBy('day')->get()
            ->map(fn ($r) => ['day' => $r->day, 'succeeded' => (int) $r->succeeded, 'failed' => (int) $r->failed, 'cancelled' => (int) $r->cancelled])
            ->keyBy('day');

        return $this->fillDays($since, $rows, ['succeeded' => 0, 'failed' => 0, 'cancelled' => 0]);
    }

    /** Puts a zero on days without anything, so that a chart shows them. */
    private function fillDays(Carbon $since, $rows, array $empty): array
    {
        $days = [];
        for ($day = $since->copy(); $day->lte(now()); $day->addDay()) {
            $key = $day->toDateString();
            $days[] = ['day' => $key, ...$empty, ...collect($rows->get($key, []))->all()];
        }

        return $days;
    }

    private function median(User $user, Carbon $since): ?int
    {
        $query = fn () => $user->runs()->where('created_at', '>=', $since)->where('status', RunStatus::Succeeded->value);
        $count = $query()->count();

        return $count === 0 ? null : (int) $query()->orderBy('duration_ms')->offset(intdiv($count, 2))->value('duration_ms');
    }
}

<?php

namespace App\Http\Resources;

use App\Models\Workflow;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Workflow */
class WorkflowResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $run = $this->latestRun;

        return [
            'id' => $this->id,
            'name' => $this->name,
            'description' => $this->description,
            'graph' => $this->graph,
            'revision' => $this->revision,
            'runs_count' => $this->runs_count ?? 0,
            'webhook_enabled' => (bool) $this->hook?->enabled,
            'latest_run' => $run === null ? null : [
                'id' => $run->id,
                'status' => $run->status->value,
                'created_at' => $run->created_at->toIso8601String(),
            ],
            'updated_at' => $this->updated_at->toIso8601String(),
        ];
    }
}

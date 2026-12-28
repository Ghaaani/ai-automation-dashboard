<?php

namespace App\Http\Resources;

use App\Models\Run;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Run */
class RunResource extends JsonResource
{
    private const TIME = 'Y-m-d\TH:i:s.v\Z';

    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'workflow' => ['id' => $this->workflow_id, 'name' => $this->workflow->name, 'revision' => $this->workflow->revision],
            'status' => $this->status->value,
            'trigger' => $this->trigger,
            'retry_of' => $this->retry_of,
            'revision' => $this->revision,
            'input' => (object) ($this->input ?? []),
            'output' => $this->output === null ? null : (object) $this->output,
            'error' => $this->error,
            'error_node' => $this->error_node,
            'created_at' => $this->created_at->format(self::TIME),
            'started_at' => $this->started_at?->format(self::TIME),
            'finished_at' => $this->finished_at?->format(self::TIME),
            'duration_ms' => $this->duration_ms,
            'graph' => $this->whenLoaded('steps', fn () => $this->graph),
            'steps' => $this->whenLoaded('steps', fn () => $this->steps->map(fn ($s) => [
                'node_id' => $s->node_id,
                'type' => $s->type,
                'label' => $s->label,
                'status' => $s->status->value,
                'attempt' => $s->attempt,
                'reused' => $s->reused,
                'input' => $s->input === null ? null : (object) $s->input,
                'output' => $s->output === null ? null : (object) $s->output,
                'error' => $s->error,
                'available_at' => $s->available_at?->format(self::TIME),
                'started_at' => $s->started_at?->format(self::TIME),
                'finished_at' => $s->finished_at?->format(self::TIME),
                'duration_ms' => $s->duration_ms,
            ])),
            'events' => $this->whenLoaded('events', fn () => $this->events->map(fn ($e) => [
                'seq' => $e->seq,
                'level' => $e->level,
                'node_id' => $e->node_id,
                'message' => $e->message,
                'at' => $e->created_at->format(self::TIME),
            ])),
            'usage' => $this->whenLoaded('usage', fn () => [
                'tokens' => $this->usage->sum(fn ($u) => $u->input_tokens + $u->output_tokens),
                'cost_micros' => $this->usage->contains(fn ($u) => $u->cost_micros === null) ? null : $this->usage->sum('cost_micros'),
                'demo' => $this->usage->isNotEmpty() && $this->usage->every(fn ($u) => $u->provider === 'demo'),
            ]),
        ];
    }
}

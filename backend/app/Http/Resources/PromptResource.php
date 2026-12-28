<?php

namespace App\Http\Resources;

use App\Models\Prompt;
use App\Workflows\Template;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Prompt */
class PromptResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'title' => $this->title,
            'description' => $this->description,
            'category' => $this->category?->name,
            'tags' => $this->tags->pluck('name'),
            'is_favorite' => $this->is_favorite,
            'draft_system' => $this->draft_system,
            'draft_body' => $this->draft_body,
            'places' => array_values(array_unique([...Template::places($this->draft_system), ...Template::places($this->draft_body)])),
            'latest_version' => $this->latest_version,
            'versions' => $this->whenLoaded('versions', fn () => $this->versions->sortByDesc('number')->values()->map(fn ($v) => [
                'number' => $v->number,
                'system' => $v->system,
                'body' => $v->body,
                'places' => array_values(array_unique([...Template::places($v->system), ...Template::places($v->body)])),
                'note' => $v->note,
                'restored_from' => $v->restored_from,
                'created_at' => $v->created_at->toIso8601String(),
            ])),
            'updated_at' => $this->updated_at->toIso8601String(),
        ];
    }
}

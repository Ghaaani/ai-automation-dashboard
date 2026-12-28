<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Prompt extends Model
{
    protected $fillable = ['title', 'description', 'category_id', 'is_favorite', 'draft_system', 'draft_body'];

    protected $attributes = ['draft_system' => '', 'draft_body' => '', 'description' => '', 'is_favorite' => false, 'latest_version' => 0];

    protected function casts(): array
    {
        return ['is_favorite' => 'boolean', 'latest_version' => 'integer', 'category_id' => 'integer'];
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    public function tags(): BelongsToMany
    {
        return $this->belongsToMany(Tag::class)->orderBy('name');
    }

    public function versions(): HasMany
    {
        return $this->hasMany(PromptVersion::class);
    }

    public function latest(): ?PromptVersion
    {
        return $this->versions()->where('number', $this->latest_version)->first();
    }
}

<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Workflow extends Model
{
    protected $fillable = ['name', 'description', 'graph'];

    protected $attributes = ['description' => '', 'revision' => 1];

    protected function casts(): array
    {
        return ['graph' => 'array', 'revision' => 'integer'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function runs(): HasMany
    {
        return $this->hasMany(Run::class);
    }

    public function latestRun(): HasOne
    {
        return $this->hasOne(Run::class)->latestOfMany('created_at');
    }

    public function hook(): HasOne
    {
        return $this->hasOne(WorkflowHook::class);
    }
}

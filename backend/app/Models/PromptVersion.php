<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use LogicException;

/** A published prompt. It never changes: going back to an old one publishes a new version with the old text. */
class PromptVersion extends Model
{
    public $timestamps = false;

    protected $fillable = ['number', 'system', 'body', 'note', 'restored_from', 'created_at'];

    protected function casts(): array
    {
        return ['number' => 'integer', 'restored_from' => 'integer', 'created_at' => 'datetime'];
    }

    protected static function booted(): void
    {
        static::updating(fn () => throw new LogicException('A published prompt version cannot be changed.'));
    }
}

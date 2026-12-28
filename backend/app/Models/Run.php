<?php

namespace App\Models;

use App\Enums\RunStatus;
use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class Run extends Model
{
    use HasUlids;

    protected $dateFormat = 'Y-m-d H:i:s.v';

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'status' => RunStatus::class,
            'graph' => 'array',
            'input' => 'array',
            'output' => 'array',
            'revision' => 'integer',
            'duration_ms' => 'integer',
            'deadline_at' => 'datetime',
            'started_at' => 'datetime',
            'finished_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function workflow(): BelongsTo
    {
        return $this->belongsTo(Workflow::class);
    }

    public function steps(): HasMany
    {
        return $this->hasMany(RunStep::class)->orderBy('position');
    }

    public function events(): HasMany
    {
        return $this->hasMany(RunEvent::class)->orderBy('seq');
    }

    public function usage(): HasMany
    {
        return $this->hasMany(UsageRecord::class);
    }

    /** Adds a line to the run's log. The number is taken from the run itself, so lines never share one. */
    public function log(string $level, string $message, ?string $nodeId = null): void
    {
        DB::transaction(function () use ($level, $message, $nodeId) {
            static::query()->whereKey($this->id)->increment('event_seq');
            $seq = (int) static::query()->whereKey($this->id)->value('event_seq');

            RunEvent::query()->create([
                'run_id' => $this->id,
                'seq' => $seq,
                'level' => $level,
                'node_id' => $nodeId,
                'message' => Str::limit($message, 480),
                'created_at' => now(),
            ]);
        });
    }
}

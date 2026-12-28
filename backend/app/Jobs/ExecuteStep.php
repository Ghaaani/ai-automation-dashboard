<?php

namespace App\Jobs;

use App\Workflows\RunEngine;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

class ExecuteStep implements ShouldQueue
{
    use Queueable;

    /** Tries are counted by the engine, per step, where the user can see them. */
    public int $tries = 1;

    public int $timeout = 130;

    public function __construct(public readonly int $stepId) {}

    public function handle(RunEngine $engine): void
    {
        $engine->execute($this->stepId);
    }
}

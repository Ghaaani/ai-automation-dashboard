<?php

namespace App\Enums;

enum StepStatus: string
{
    case Pending = 'pending';     // not reached yet
    case Queued = 'queued';       // handed to a worker, or waiting for its next try
    case Running = 'running';
    case Waiting = 'waiting';     // a "Wait" step that is counting down
    case Succeeded = 'succeeded';
    case Failed = 'failed';
    case Skipped = 'skipped';     // on a branch that was not taken
    case Cancelled = 'cancelled'; // the run ended first

    public function isFinished(): bool
    {
        return in_array($this, [self::Succeeded, self::Failed, self::Skipped, self::Cancelled], true);
    }

    /** @return list<string> */
    public static function open(): array
    {
        return [self::Pending->value, self::Queued->value, self::Running->value, self::Waiting->value];
    }
}

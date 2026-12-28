<?php

namespace App\Enums;

enum RunStatus: string
{
    case Queued = 'queued';
    case Running = 'running';
    case Succeeded = 'succeeded';
    case Failed = 'failed';
    case Cancelled = 'cancelled';
    case TimedOut = 'timed_out';

    public function isFinished(): bool
    {
        return ! in_array($this, [self::Queued, self::Running], true);
    }

    /** @return list<string> */
    public static function active(): array
    {
        return [self::Queued->value, self::Running->value];
    }
}

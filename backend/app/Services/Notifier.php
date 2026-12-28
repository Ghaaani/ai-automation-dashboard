<?php

namespace App\Services;

use App\Enums\RunStatus;
use App\Models\Notification;
use App\Models\Run;
use App\Models\User;
use Illuminate\Support\Str;

class Notifier
{
    public function send(User $user, string $type, string $title, string $body = '', ?string $runId = null, ?string $dedupeKey = null): void
    {
        // insertOrIgnore lets the unique key settle two alerts that arrive at the same moment.
        Notification::query()->insertOrIgnore([
            'user_id' => $user->id,
            'run_id' => $runId,
            'type' => $type,
            'title' => Str::limit($title, 150),
            'body' => Str::limit($body, 480),
            'dedupe_key' => $dedupeKey,
            'created_at' => now(),
        ]);
    }

    public function runFinished(Run $run): void
    {
        $user = $run->user;
        $name = $run->workflow->name;

        match ($run->status) {
            RunStatus::Failed => $this->send($user, 'run_failed', "{$name} failed", (string) $run->error, $run->id, "run:{$run->id}"),
            RunStatus::TimedOut => $this->send($user, 'run_failed', "{$name} took too long", (string) $run->error, $run->id, "run:{$run->id}"),
            RunStatus::Succeeded => $user->setting('notify_on_success')
                ? $this->send($user, 'run_succeeded', "{$name} finished", '', $run->id, "run:{$run->id}")
                : null,
            default => null,
        };
    }

    /** One warning near the daily limit and one at the limit, each at most once a day. */
    public function usage(User $user, int $before, int $after): void
    {
        $limit = (int) $user->setting('daily_token_limit');
        $warnAt = (int) floor($limit * config('dashboard.ai.alert_at'));
        $day = now()->toDateString();

        if ($before < $limit && $after >= $limit) {
            $this->send($user, 'usage_alert', 'Daily token limit reached', 'AI steps and chat stop until midnight UTC, or until you raise the limit in Settings.', null, "usage:limit:{$day}");
        } elseif ($before < $warnAt && $after >= $warnAt) {
            $this->send($user, 'usage_alert', 'Most of today’s tokens are used', number_format($after).' of '.number_format($limit).' tokens.', null, "usage:warn:{$day}");
        }
    }
}

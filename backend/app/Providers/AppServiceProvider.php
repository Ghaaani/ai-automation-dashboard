<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Events\TransactionBeginning;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;
use PDOException;

class AppServiceProvider extends ServiceProvider
{
    public function boot(): void
    {
        // Find forgotten eager loads and misspelled fields while developing, not in production.
        Model::shouldBeStrict(! $this->app->isProduction());

        $this->takeTurnsOnSqlite();

        $byUser = fn (Request $r) => 'u'.($r->user()?->id ?? $r->ip());

        RateLimiter::for('public', fn (Request $r) => Limit::perMinute(60)->by($r->ip()));
        RateLimiter::for('register', fn (Request $r) => [Limit::perMinute(5)->by($r->ip()), Limit::perHour(20)->by('hour:'.$r->ip())]);
        // Per account and address, and per address, so that one person cannot try many accounts either.
        RateLimiter::for('login', fn (Request $r) => [
            Limit::perMinute(5)->by(mb_strtolower((string) (is_string($r->input('email')) ? $r->input('email') : '')).'|'.$r->ip()),
            Limit::perMinute(20)->by('ip:'.$r->ip()),
        ]);
        RateLimiter::for('password', fn (Request $r) => Limit::perMinute(5)->by($byUser($r)));
        // A run page asks about once a second, so this leaves room for a few open tabs.
        RateLimiter::for('api', fn (Request $r) => Limit::perMinute(300)->by($byUser($r)));
        RateLimiter::for('ai', fn (Request $r) => Limit::perMinute(20)->by($byUser($r)));
        RateLimiter::for('runs', fn (Request $r) => Limit::perMinute((int) config('dashboard.runs.starts_per_minute'))->by($byUser($r)));
        RateLimiter::for('hooks', fn (Request $r) => [Limit::perMinute(60)->by('hook:'.$r->route('publicId')), Limit::perMinute(120)->by($r->ip())]);
    }

    /**
     * SQLite lets one connection write at a time. Two transactions that read first and write later get
     * "database is locked" at once, without waiting. Laravel avoids that with "BEGIN IMMEDIATE", but only
     * on PHP 8.4. On 8.3, a write that changes nothing takes the lock at the start of the transaction.
     */
    private function takeTurnsOnSqlite(): void
    {
        if (PHP_VERSION_ID >= 80400) {
            return;
        }

        Event::listen(function (TransactionBeginning $event) {
            if ($event->connection->getDriverName() !== 'sqlite' || $event->connection->transactionLevel() > 1) {
                return;
            }

            try {
                $event->connection->getPdo()->exec('DELETE FROM jobs WHERE 0');
            } catch (PDOException $e) {
                // The first migrations run before there is a jobs table.
                if (! str_contains($e->getMessage(), 'no such table')) {
                    throw $e;
                }
            }
        });
    }
}

<?php

use App\Models\HookDelivery;
use App\Workflows\RunEngine;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('runs:sweep', function (RunEngine $engine) {
    $this->info($engine->sweep().' stuck runs ended.');
})->purpose('End runs that are past their time limit or lost their worker');

Artisan::command('hooks:prune', function () {
    $days = (int) config('dashboard.hooks.keep_deliveries_days');
    $this->info(HookDelivery::query()->where('created_at', '<', now()->subDays($days))->delete().' old webhook deliveries removed.');
})->purpose('Forget webhook deliveries that can no longer be repeated');

Schedule::command('runs:sweep')->everyMinute()->withoutOverlapping();
Schedule::command('hooks:prune')->daily();
Schedule::command('sanctum:prune-expired --hours=24')->daily();

<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;

/** Facts the front end needs before anyone signs in. */
class MetaController extends Controller
{
    public function __invoke(): JsonResponse
    {
        $ai = config('dashboard.ai');

        return response()->json(['data' => [
            'registration_open' => config('dashboard.registration_open'),
            'models' => collect($ai['models'])->map(fn ($m, $id) => ['id' => $id, ...$m])->values(),
            'prices_checked_on' => $ai['prices_checked_on'],
            'max_daily_token_limit' => $ai['max_daily_token_limit'],
            'max_wait_seconds' => config('dashboard.runs.max_wait_seconds'),
        ]]);
    }
}

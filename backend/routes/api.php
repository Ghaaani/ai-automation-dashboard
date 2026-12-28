<?php

use App\Http\Controllers\Api\V1 as Api;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function () {
    Route::get('meta', Api\MetaController::class)->middleware('throttle:public');
    Route::post('auth/register', [Api\AuthController::class, 'register'])->middleware('throttle:register');
    Route::post('auth/login', [Api\AuthController::class, 'login'])->middleware('throttle:login');
    Route::post('hooks/{publicId}', [Api\HookController::class, 'receive'])->whereUuid('publicId')->middleware('throttle:hooks');

    Route::middleware(['auth:sanctum', 'throttle:api'])->group(function () {
        Route::post('auth/logout', [Api\AuthController::class, 'logout']);
        Route::get('me', [Api\AuthController::class, 'me']);
        Route::patch('me', [Api\AuthController::class, 'update']);
        Route::put('me/password', [Api\AuthController::class, 'password'])->middleware('throttle:password');
        Route::delete('me', [Api\AuthController::class, 'destroy'])->middleware('throttle:password');

        Route::get('dashboard', [Api\ReportController::class, 'dashboard']);
        Route::get('usage', [Api\ReportController::class, 'usage']);

        Route::get('prompts/facets', [Api\PromptController::class, 'facets']);
        Route::apiResource('prompts', Api\PromptController::class)->whereNumber('prompt');
        Route::post('prompts/{prompt}/versions', [Api\PromptController::class, 'publish'])->whereNumber('prompt');
        Route::post('prompts/{prompt}/versions/{number}/restore', [Api\PromptController::class, 'restore'])->whereNumber(['prompt', 'number']);

        Route::apiResource('chats', Api\ChatController::class)->whereNumber('chat');
        Route::post('chats/{chat}/messages', [Api\ChatController::class, 'send'])->whereNumber('chat')->middleware('throttle:ai');

        Route::apiResource('workflows', Api\WorkflowController::class)->whereNumber('workflow');
        Route::prefix('workflows/{workflow}')->whereNumber('workflow')->group(function () {
            Route::post('duplicate', [Api\WorkflowController::class, 'duplicate']);
            Route::get('timings', [Api\WorkflowController::class, 'timings']);
            Route::post('runs', [Api\WorkflowController::class, 'run'])->middleware('throttle:runs');
            Route::get('hook', [Api\HookController::class, 'show']);
            Route::post('hook', [Api\HookController::class, 'store']);
            Route::patch('hook', [Api\HookController::class, 'update']);
            Route::delete('hook', [Api\HookController::class, 'destroy']);
        });

        Route::get('runs', [Api\RunController::class, 'index']);
        Route::prefix('runs/{run}')->whereUlid('run')->group(function () {
            Route::get('/', [Api\RunController::class, 'show']);
            Route::post('cancel', [Api\RunController::class, 'cancel']);
            Route::post('retry', [Api\RunController::class, 'retry'])->middleware('throttle:runs');
        });

        Route::get('ai-key', [Api\AiKeyController::class, 'show']);
        Route::put('ai-key', [Api\AiKeyController::class, 'store']);
        Route::post('ai-key/check', [Api\AiKeyController::class, 'check'])->middleware('throttle:ai');
        Route::delete('ai-key', [Api\AiKeyController::class, 'destroy']);

        Route::apiResource('connections', Api\ConnectionController::class)->except('show')->whereNumber('connection');
        Route::post('connections/{connection}/test', [Api\ConnectionController::class, 'test'])->whereNumber('connection')->middleware('throttle:ai');

        Route::get('notifications', [Api\NotificationController::class, 'index']);
        Route::post('notifications/read', [Api\NotificationController::class, 'read']);
    });
});

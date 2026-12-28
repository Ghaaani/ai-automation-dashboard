<?php

use App\Http\Middleware\ApiGuards;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->prependToGroup('api', ApiGuards::class);
        $middleware->redirectGuestsTo(fn () => null);

        if ($proxies = env('TRUSTED_PROXIES')) {
            $middleware->trustProxies(at: $proxies === '*' ? '*' : explode(',', $proxies));
        }
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(fn (Request $request) => true);

        // Say "not found" without the name of the class or the id that was tried.
        $exceptions->render(fn (NotFoundHttpException $e) => response()->json(['message' => 'Not found.', 'code' => 'not_found'], 404));

        $exceptions->render(function (ThrottleRequestsException $e) {
            $seconds = (int) ($e->getHeaders()['Retry-After'] ?? 60);

            return response()->json(['message' => "That was a lot at once. Try again in {$seconds} s.", 'code' => 'slow_down'], 429, $e->getHeaders());
        });
    })->create();

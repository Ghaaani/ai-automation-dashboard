<?php

use Illuminate\Support\Facades\Route;

// This server is an API. The screens are a separate program in ../frontend.
Route::get('/', fn () => response()->json(['name' => config('app.name'), 'api' => url('/api/v1'), 'health' => url('/up')]));

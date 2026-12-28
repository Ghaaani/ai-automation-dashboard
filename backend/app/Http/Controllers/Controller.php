<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use Illuminate\Http\Request;

abstract class Controller
{
    /** The browser sends one key per press, so a double click or a repeated request starts one run. */
    protected function idempotencyKey(Request $request): ?string
    {
        $key = $request->header('Idempotency-Key');

        if ($key === null) {
            return null;
        }
        if (! preg_match('/^[A-Za-z0-9_:.-]{8,90}$/', $key)) {
            throw new ApiProblem('The Idempotency-Key header should be 8 to 90 letters, numbers or dashes.', 422, 'bad_key');
        }

        return $key;
    }
}

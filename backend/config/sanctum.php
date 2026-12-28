<?php

return [

    // No cookie sign-in: every request carries a bearer token.
    'stateful' => [],

    'guard' => [],

    // Upper limit in minutes for any token. Each token also gets its own, shorter end date.
    'expiration' => 60 * 24 * 30,

    'token_prefix' => env('SANCTUM_TOKEN_PREFIX', 'aad_'),

    'middleware' => [],

];

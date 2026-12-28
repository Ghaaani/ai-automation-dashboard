<?php

return [

    'paths' => ['api/*'],

    'allowed_methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],

    // Only the addresses the front end is served from. Never use * here.
    'allowed_origins' => array_values(array_filter(array_map('trim', explode(',', (string) env('FRONTEND_URLS', 'http://localhost:5173'))))),

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['Accept', 'Authorization', 'Content-Type', 'Idempotency-Key'],

    'exposed_headers' => ['Retry-After'],

    'max_age' => 3600,

    // Sign-in uses a bearer token, not a cookie.
    'supports_credentials' => false,

];

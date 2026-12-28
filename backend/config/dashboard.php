<?php

return [

    'registration_open' => (bool) env('REGISTRATION_OPEN', true),

    // How long a sign-in lasts, in hours.
    'token_hours' => (int) env('TOKEN_HOURS', 12),
    'token_hours_remembered' => (int) env('TOKEN_HOURS_REMEMBERED', 24 * 14),

    'ai' => [

        // "auto": the user's own key, then the server's key, then the demo provider. "demo": never call OpenAI.
        'mode' => env('AI_MODE', 'auto'),

        'openai' => [
            'key' => env('OPENAI_API_KEY'),
            'base_url' => env('OPENAI_BASE_URL', 'https://api.openai.com/v1'),
            'timeout' => (int) env('OPENAI_TIMEOUT', 90),
        ],

        'default_model' => env('OPENAI_MODEL', 'gpt-6-luna'),

        // US dollars per million tokens, standard rate, copied from
        // https://developers.openai.com/api/docs/pricing on 2026-12-28.
        // Check them again before relying on the cost figures.
        'prices_checked_on' => '2026-12-28',
        'models' => [
            'gpt-6-luna' => ['label' => 'GPT-6 Luna', 'input' => 0.10, 'output' => 0.50],
            'gpt-6.1-terra' => ['label' => 'GPT-6.1 Terra', 'input' => 1.00, 'output' => 5.00],
            'gpt-6.2-sol' => ['label' => 'GPT-6.2 Sol', 'input' => 2.00, 'output' => 10.00],
        ],

        'default_daily_token_limit' => (int) env('AI_DAILY_TOKEN_LIMIT', 100000),
        'max_daily_token_limit' => (int) env('AI_MAX_DAILY_TOKEN_LIMIT', 2000000),
        // Share of the daily limit at which the user gets a warning.
        'alert_at' => 0.8,
        'max_output_tokens' => 4000,
        // Older chat messages are left out of a request after this many characters.
        'chat_history_chars' => 24000,
        // Pause between words of a demo answer in the chat, so streaming can be seen. Milliseconds.
        'demo_word_delay_ms' => (int) env('AI_DEMO_WORD_DELAY_MS', 25),
    ],

    'runs' => [
        'max_nodes' => 40,
        'max_edges' => 80,
        'max_active_per_user' => (int) env('RUNS_MAX_ACTIVE', 5),
        'starts_per_minute' => (int) env('RUNS_PER_MINUTE', 20),
        // A run that is not finished after this many seconds is stopped.
        'deadline_seconds' => (int) env('RUN_DEADLINE_SECONDS', 600),
        // A step that is still "running" after this many seconds lost its worker.
        'step_stale_seconds' => 150,
        'max_wait_seconds' => 120,
        // Bytes of JSON kept per step input or output.
        'max_payload_bytes' => 65536,
    ],

    'outbound' => [
        'timeout' => 20,
        'max_response_bytes' => 262144,
        'ports' => [80, 443],
        // Escape hatch for local work only, for example "localhost:5678" for n8n on your own computer.
        // Ignored when APP_ENV is production.
        'allow_private' => array_values(array_filter(array_map('trim', explode(',', (string) env('OUTBOUND_ALLOW_PRIVATE', ''))))),
    ],

    'hooks' => [
        // Signed webhooks older or newer than this many seconds are refused.
        'tolerance_seconds' => 300,
        'keep_deliveries_days' => 7,
    ],

];

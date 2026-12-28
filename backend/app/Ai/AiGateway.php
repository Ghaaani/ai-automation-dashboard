<?php

namespace App\Ai;

use App\Models\UsageRecord;
use App\Models\User;
use App\Services\Notifier;

/** The only door to an AI model. It picks the provider, keeps to the daily limit and writes down the usage. */
class AiGateway
{
    public function __construct(private readonly Notifier $notifier) {}

    public function providerFor(User $user): AiProvider
    {
        $config = config('dashboard.ai');

        if ($config['mode'] !== 'demo') {
            $key = $user->aiKey?->secret ?: $config['openai']['key'];
            if ($key) {
                return $this->openAi($key);
            }
        }

        return new DemoProvider($config['demo_word_delay_ms']);
    }

    public function openAi(string $key): OpenAiProvider
    {
        $config = config('dashboard.ai.openai');

        return new OpenAiProvider($key, $config['base_url'], $config['timeout']);
    }

    /** @param  callable(string): void|null  $onText */
    public function ask(User $user, AiRequest $request, string $source, ?string $runId = null, ?callable $onText = null): AiResult
    {
        $this->checkDailyLimit($user);

        $provider = $this->providerFor($user);
        $started = hrtime(true);

        $result = $onText === null ? $provider->complete($request) : $provider->stream($request, $onText);

        $this->record($user, $request, $result, $source, $runId, (int) ((hrtime(true) - $started) / 1e6));

        return $result;
    }

    public function tokensToday(User $user): int
    {
        return (int) $user->usage()
            ->where('created_at', '>=', now()->startOfDay())
            ->selectRaw('coalesce(sum(input_tokens + output_tokens), 0) as total')
            ->value('total');
    }

    /** Millionths of a dollar, or null when we have no price for the model. Demo answers cost nothing. */
    public static function cost(string $provider, string $model, int $input, int $output): ?int
    {
        if ($provider === 'demo') {
            return 0;
        }

        $price = config('dashboard.ai.models')[$model] ?? null;

        return $price === null ? null : (int) round($input * $price['input'] + $output * $price['output']);
    }

    private function checkDailyLimit(User $user): void
    {
        $limit = (int) $user->setting('daily_token_limit');

        if ($this->tokensToday($user) >= $limit) {
            throw new AiException('Your daily limit of '.number_format($limit).' tokens is used up. It starts again at midnight UTC, or you can raise it in Settings.', 'daily_limit');
        }
    }

    private function record(User $user, AiRequest $request, AiResult $result, string $source, ?string $runId, int $durationMs): void
    {
        $before = $this->tokensToday($user);

        $user->usage()->save(new UsageRecord([
            'run_id' => $runId,
            'source' => $source,
            'provider' => $result->provider,
            'model' => $request->model,
            'input_tokens' => $result->inputTokens,
            'output_tokens' => $result->outputTokens,
            'cost_micros' => self::cost($result->provider, $request->model, $result->inputTokens, $result->outputTokens),
            'duration_ms' => $durationMs,
            'created_at' => now(),
        ]));

        $this->notifier->usage($user, $before, $before + $result->inputTokens + $result->outputTokens);
    }
}

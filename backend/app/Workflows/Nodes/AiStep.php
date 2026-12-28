<?php

namespace App\Workflows\Nodes;

use App\Ai\AiException;
use App\Ai\AiGateway;
use App\Ai\AiRequest;
use App\Workflows\StepContext;
use App\Workflows\StepFailure;
use App\Workflows\StepResult;
use App\Workflows\Template;

class AiStep implements StepHandler
{
    public function __construct(private readonly AiGateway $ai) {}

    public function run(StepContext $context): StepResult
    {
        [$system, $prompt, $from] = $this->question($context);
        $model = (string) ($context->config['model'] ?? '') ?: (string) $context->user->setting('default_model');
        $fields = ($context->config['answer'] ?? 'text') === 'fields' ? array_values($context->config['fields'] ?? []) : [];
        $limit = min(max((int) ($context->config['max_tokens'] ?? 800), 16), (int) config('dashboard.ai.max_output_tokens'));

        try {
            $result = $this->ai->ask(
                $context->user,
                new AiRequest($model, $system, [['role' => 'user', 'content' => $prompt]], $limit, $fields),
                source: 'run',
                runId: $context->run->id,
            );
        } catch (AiException $e) {
            throw new StepFailure($e->getMessage(), $e->retryable, $e->retryAfter);
        }

        $tokens = $result->inputTokens + $result->outputTokens;
        $who = $result->provider === 'demo' ? 'Demo answer, no model was called' : "Answered by {$model}";

        return StepResult::done(
            $result->data ?? ['text' => $result->text],
            ['prompt' => $prompt, 'system' => $system, 'model' => $model, 'provider' => $result->provider, 'from' => $from],
            "{$who}, {$tokens} tokens".($result->cutShort ? '. The answer reached its limit and is cut short' : ''),
        );
    }

    /** @return array{string, string, ?string} */
    private function question(StepContext $context): array
    {
        if (empty($context->config['prompt_id'])) {
            return [$context->text('system'), $context->text('prompt'), null];
        }

        $prompt = $context->user->prompts()->find($context->config['prompt_id']);
        $number = (int) ($context->config['prompt_version'] ?? 0) ?: $prompt?->latest_version;
        $version = $prompt?->versions()->where('number', $number)->first();

        if ($version === null) {
            throw new StepFailure('The prompt this step uses was deleted.');
        }

        // The prompt's own places ({{message}}) are filled from the rows of this step.
        $own = new Template($context->rows('variables'));

        return [$own->text($version->system), $own->text($version->body), "{$prompt->title}, version {$number}"];
    }
}

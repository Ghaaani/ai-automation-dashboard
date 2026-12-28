<?php

namespace App\Ai;

use GuzzleHttp\Exception\GuzzleException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/** Talks to the OpenAI Responses API. Answers are not stored at OpenAI (store: false). */
class OpenAiProvider implements AiProvider
{
    public function __construct(
        private readonly string $key,
        private readonly string $baseUrl,
        private readonly int $timeout = 90,
    ) {}

    public function name(): string
    {
        return 'openai';
    }

    public function complete(AiRequest $request): AiResult
    {
        try {
            $response = $this->client()->post('/responses', $this->body($request));
        } catch (ConnectionException) {
            throw $this->unreachable();
        }

        $this->failOnError($response);

        return $this->read($response->json() ?? [], $request);
    }

    public function stream(AiRequest $request, callable $onText): AiResult
    {
        try {
            $response = $this->client()->withOptions(['stream' => true])->post('/responses', [...$this->body($request), 'stream' => true]);
        } catch (ConnectionException) {
            throw $this->unreachable();
        }

        $this->failOnError($response);

        $body = $response->toPsrResponse()->getBody();
        $buffer = '';
        $final = null;

        try {
            while (! $body->eof()) {
                $buffer .= str_replace("\r\n", "\n", $body->read(2048));

                while (($end = strpos($buffer, "\n\n")) !== false) {
                    $event = $this->parseEvent(substr($buffer, 0, $end));
                    $buffer = substr($buffer, $end + 2);

                    match ($event['type'] ?? null) {
                        'response.output_text.delta', 'response.refusal.delta' => $onText((string) ($event['delta'] ?? '')),
                        'response.completed', 'response.incomplete' => $final = $event['response'] ?? [],
                        'response.failed' => throw $this->fromError($event['response']['error'] ?? [], 502),
                        'error' => throw $this->fromError($event, 502),
                        default => null,
                    };
                }
            }
        } catch (GuzzleException|\RuntimeException $e) {
            throw $e instanceof AiException ? $e : $this->unreachable();
        }

        if ($final === null) {
            throw new AiException('OpenAI closed the connection before the answer was complete.', 'incomplete', true);
        }

        return $this->read($final, $request);
    }

    private function client(): PendingRequest
    {
        return Http::baseUrl(rtrim($this->baseUrl, '/'))
            ->withToken($this->key)
            ->acceptJson()
            ->connectTimeout(10)
            ->timeout($this->timeout)
            ->withoutRedirecting();
    }

    /** @return array<string, mixed> */
    private function body(AiRequest $request): array
    {
        $body = [
            'model' => $request->model,
            'input' => $request->messages,
            'max_output_tokens' => $request->maxOutputTokens,
            'store' => false,
        ];

        if ($request->system !== '') {
            $body['instructions'] = $request->system;
        }

        if ($request->fields !== []) {
            $body['text'] = ['format' => [
                'type' => 'json_schema',
                'name' => 'fields',
                'strict' => true,
                'schema' => FieldSchema::toJsonSchema($request->fields),
            ]];
        }

        return $body;
    }

    /** @param array<string, mixed> $json */
    private function read(array $json, AiRequest $request): AiResult
    {
        $text = '';

        foreach ($json['output'] ?? [] as $item) {
            foreach (($item['type'] ?? null) === 'message' ? ($item['content'] ?? []) : [] as $part) {
                if (($part['type'] ?? null) === 'refusal' && $request->fields !== []) {
                    throw new AiException('The model declined to answer: '.($part['refusal'] ?? ''), 'refused');
                }
                $text .= $part['text'] ?? $part['refusal'] ?? '';
            }
        }

        $cutShort = ($json['status'] ?? null) === 'incomplete';

        if ($text === '') {
            throw $cutShort
                ? new AiException('The answer limit was used up before the model wrote anything. Raise the limit for this step.', 'incomplete')
                : new AiException('OpenAI sent an empty answer.', 'empty', true);
        }

        $data = null;
        if ($request->fields !== []) {
            if ($cutShort) {
                throw new AiException('The answer was cut off by the answer limit. Raise the limit for this step.', 'incomplete');
            }
            $data = FieldSchema::read($text, $request->fields);
        }

        return new AiResult(
            text: $text,
            inputTokens: (int) ($json['usage']['input_tokens'] ?? 0),
            outputTokens: (int) ($json['usage']['output_tokens'] ?? 0),
            provider: $this->name(),
            data: $data,
            cutShort: $cutShort,
        );
    }

    private function failOnError(Response $response): void
    {
        if ($response->successful()) {
            return;
        }

        $error = json_decode($response->body(), true)['error'] ?? [];
        $retryAfter = is_numeric($response->header('Retry-After')) ? (int) $response->header('Retry-After') : null;

        throw $this->fromError(is_array($error) ? $error : [], $response->status(), $retryAfter);
    }

    /**
     * Turns an OpenAI error into a sentence for the user. OpenAI's own text is never shown,
     * because it can repeat part of the key.
     *
     * @param  array<string, mixed>  $error
     */
    private function fromError(array $error, int $status, ?int $retryAfter = null): AiException
    {
        $code = (string) ($error['code'] ?? '');

        return match (true) {
            $status === 401 => new AiException('OpenAI did not accept the API key.', 'bad_key'),
            $status === 403 => new AiException('This API key may not use this model.', 'forbidden'),
            $status === 404, $code === 'model_not_found' => new AiException('OpenAI does not know this model, or the key has no access to it.', 'unknown_model'),
            $code === 'insufficient_quota' => new AiException('The OpenAI account has no credit left.', 'no_credit'),
            $status === 429, $code === 'rate_limit_exceeded' => new AiException('OpenAI asked us to slow down.', 'rate_limited', true, $retryAfter),
            $status >= 500 => new AiException('OpenAI had a problem on its side.', 'provider_down', true, $retryAfter),
            default => new AiException('OpenAI refused the request (status '.$status.').', 'refused_request'),
        };
    }

    private function unreachable(): AiException
    {
        return new AiException('OpenAI could not be reached in time.', 'unreachable', true);
    }

    /** @return array<string, mixed> */
    private function parseEvent(string $block): array
    {
        $data = '';
        foreach (explode("\n", $block) as $line) {
            if (str_starts_with($line, 'data:')) {
                $data .= ltrim(substr($line, 5));
            }
        }

        return json_decode($data, true) ?: [];
    }
}

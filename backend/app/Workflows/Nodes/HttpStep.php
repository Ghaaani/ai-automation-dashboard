<?php

namespace App\Workflows\Nodes;

use App\Outbound\OutboundClient;
use App\Outbound\OutboundException;
use App\Workflows\StepContext;
use App\Workflows\StepFailure;
use App\Workflows\StepResult;
use App\Workflows\Template;

class HttpStep implements StepHandler
{
    /** Set by us or by the connection itself. */
    private const FIXED_HEADERS = ['host', 'content-length', 'transfer-encoding', 'connection', 'expect'];

    public function __construct(private readonly OutboundClient $client) {}

    public function run(StepContext $context): StepResult
    {
        $method = (string) ($context->config['method'] ?? 'GET');
        // Values inside the address are encoded, so they cannot change where it leads.
        $url = $this->fillUrl(trim((string) $context->config['url']), $context);
        $fields = $context->rows('fields');
        $body = null;

        if ($method === 'GET' && $fields !== []) {
            $url .= (str_contains($url, '?') ? '&' : '?').http_build_query(array_map(Template::toText(...), $fields));
        } elseif ($method !== 'GET' && $fields !== []) {
            $body = (string) json_encode($fields, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        }

        $headers = [];
        foreach ($context->rows('headers') as $name => $value) {
            if (preg_match('/^[A-Za-z0-9-]+$/', $name) && ! in_array(strtolower($name), self::FIXED_HEADERS, true)) {
                $headers[$name] = str_replace(["\r", "\n"], ' ', Template::toText($value));
            }
        }

        try {
            $answer = $this->client->send($method, $url, $headers, $body);
        } catch (OutboundException $e) {
            throw new StepFailure($e->getMessage(), $e->retryable);
        }

        self::failOnStatus($answer['status'], (string) parse_url($url, PHP_URL_HOST));

        return StepResult::done(
            $answer,
            ['method' => $method, 'url' => $url, 'fields' => (object) $fields, 'headers' => array_keys($headers)],
            "Answered {$answer['status']}",
        );
    }

    public static function failOnStatus(int $status, string $host): void
    {
        if ($status >= 400) {
            throw new StepFailure("{$host} answered with error {$status}.", $status >= 500 || in_array($status, [408, 425, 429], true));
        }
    }

    private function fillUrl(string $url, StepContext $context): string
    {
        return (string) preg_replace_callback(
            '/\{\{[^}]*\}\}/',
            fn (array $m) => rawurlencode($context->template->text($m[0])),
            $url,
        );
    }
}

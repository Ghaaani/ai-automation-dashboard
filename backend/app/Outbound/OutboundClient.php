<?php

namespace App\Outbound;

use GuzzleHttp\Exception\TransferException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Http;

/** Calls addresses that users typed: checked first, no redirects, short timeout, small answers. */
class OutboundClient
{
    public function __construct(private readonly OutboundGuard $guard) {}

    /**
     * @param  array<string, string>  $headers
     * @return array{status: int, body: mixed}
     */
    public function send(string $method, string $url, array $headers = [], ?string $body = null): array
    {
        $target = $this->guard->check($url);
        $limit = (int) config('dashboard.outbound.max_response_bytes');
        $ip = str_contains($target['ip'], ':') ? "[{$target['ip']}]" : $target['ip'];

        $sink = new LimitedSink($limit);

        // Do not use the "stream" option here: it switches Guzzle away from curl, and then the
        // address checked above would be looked up a second time.
        $request = Http::withHeaders(['User-Agent' => 'AI-Automation-Dashboard', ...$headers])
            ->timeout((int) config('dashboard.outbound.timeout'))
            ->connectTimeout(8)
            ->withoutRedirecting()
            ->sink($sink)
            ->withOptions([
                'proxy' => '',
                'curl' => [CURLOPT_RESOLVE => ["{$target['host']}:{$target['port']}:{$ip}"]],
            ]);

        if ($body !== null) {
            $request = $request->withBody($body, $headers['Content-Type'] ?? 'application/json');
        }

        try {
            $response = $request->send($method, $url);
            $text = $response->body();
        } catch (ConnectionException|RequestException|TransferException) {
            if ($sink->full) {
                throw new OutboundException("The answer from {$target['host']} is too big. The limit is ".intdiv($limit, 1024).' KB.');
            }
            throw new OutboundException("{$target['host']} did not answer in time.", true);
        }

        if (strlen($text) > $limit) {
            throw new OutboundException("The answer from {$target['host']} is too big. The limit is ".intdiv($limit, 1024).' KB.');
        }

        $status = $response->status();
        if ($status >= 300 && $status < 400) {
            throw new OutboundException("{$target['host']} answered with a redirect. Use the final address instead.");
        }

        $json = json_decode($text, true);

        return ['status' => $status, 'body' => json_last_error() === JSON_ERROR_NONE && $text !== '' ? $json : mb_scrub($text)];
    }
}

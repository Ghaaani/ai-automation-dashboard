<?php

namespace App\Services;

use App\Models\Connection;
use App\Outbound\OutboundClient;
use App\Support\Signature;

/** Sends signed JSON to the webhook address of an n8n workflow. */
class N8nSender
{
    public function __construct(private readonly OutboundClient $client) {}

    /**
     * @param  array<string, mixed>  $payload
     * @return array{status: int, body: mixed}
     */
    public function send(Connection $connection, array $payload, string $deliveryId): array
    {
        $body = (string) json_encode((object) $payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $timestamp = now()->getTimestamp();

        return $this->client->send('POST', $connection->url, [
            'Content-Type' => 'application/json',
            'X-Timestamp' => (string) $timestamp,
            'X-Signature' => Signature::make($connection->secret, $timestamp, $body),
            // The same for every try of one step, so the other side can ignore a repeat.
            'X-Delivery-Id' => $deliveryId,
        ], $body);
    }
}

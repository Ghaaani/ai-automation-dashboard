<?php

namespace App\Support;

/**
 * One signature for both directions: webhooks that come in and calls that go out to n8n.
 * The signed text is "{unix time}.{raw body}", so neither the body nor the time can be changed on the way.
 */
class Signature
{
    public static function make(string $secret, int $timestamp, string $body): string
    {
        return 'sha256='.hash_hmac('sha256', $timestamp.'.'.$body, $secret);
    }

    public static function matches(string $secret, int $timestamp, string $body, string $given): bool
    {
        return hash_equals(self::make($secret, $timestamp, $body), $given);
    }

    public static function newSecret(): string
    {
        return 'whsec_'.bin2hex(random_bytes(24));
    }
}

<?php

namespace App\Ai;

final class AiResult
{
    /** @param array<string, mixed>|null $data */
    public function __construct(
        public readonly string $text,
        public readonly int $inputTokens,
        public readonly int $outputTokens,
        public readonly string $provider,
        public readonly ?array $data = null,
        public readonly bool $cutShort = false,
    ) {}
}

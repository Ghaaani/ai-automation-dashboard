<?php

namespace App\Ai;

/** What we ask a model, in our own words. No provider detail leaks past this class. */
final class AiRequest
{
    /**
     * @param  list<array{role: string, content: string}>  $messages
     * @param  list<array{name: string, type: string, description?: string, options?: list<string>}>  $fields
     */
    public function __construct(
        public readonly string $model,
        public readonly string $system,
        public readonly array $messages,
        public readonly int $maxOutputTokens = 800,
        public readonly array $fields = [],
    ) {}
}

<?php

namespace App\Workflows;

final class StepResult
{
    /**
     * @param  array<string, mixed>  $output
     * @param  array<string, mixed>  $input  what the step really used, for the run page
     */
    private function __construct(
        public readonly array $output,
        public readonly array $input,
        public readonly ?string $note = null,
        public readonly ?int $waitSeconds = null,
    ) {}

    /**
     * @param  array<string, mixed>  $output
     * @param  array<string, mixed>  $input
     */
    public static function done(array $output, array $input = [], ?string $note = null): self
    {
        return new self($output, $input, $note);
    }

    /** Frees the worker and comes back later. */
    public static function waitFor(int $seconds): self
    {
        return new self([], ['seconds' => $seconds], null, $seconds);
    }
}

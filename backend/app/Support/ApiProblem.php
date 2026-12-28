<?php

namespace App\Support;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/** An expected problem that the person can do something about. It is shown as is, so keep secrets out of the text. */
class ApiProblem extends RuntimeException
{
    /** @param array<string, mixed> $extra */
    public function __construct(
        string $message,
        public readonly int $status = 422,
        public readonly string $problem = 'invalid',
        public readonly array $extra = [],
    ) {
        parent::__construct($message);
    }

    public function render(): JsonResponse
    {
        return response()->json(['message' => $this->getMessage(), 'code' => $this->problem, ...$this->extra], $this->status);
    }

    public function report(): bool
    {
        return true; // Expected, so it stays out of the error log.
    }
}

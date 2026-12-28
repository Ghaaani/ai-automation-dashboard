<?php

namespace App\Workflows;

use RuntimeException;

/** A step that did not work. The message is shown to the user, so it must never hold a secret. */
class StepFailure extends RuntimeException
{
    public function __construct(string $message, public readonly bool $retryable = false, public readonly ?int $retryAfter = null)
    {
        parent::__construct($message);
    }
}

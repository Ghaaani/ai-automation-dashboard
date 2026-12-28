<?php

namespace App\Outbound;

use RuntimeException;

class OutboundException extends RuntimeException
{
    public function __construct(string $message, public readonly bool $retryable = false)
    {
        parent::__construct($message);
    }
}

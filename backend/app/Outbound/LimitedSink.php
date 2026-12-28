<?php

namespace App\Outbound;

use GuzzleHttp\Psr7\StreamDecoratorTrait;
use GuzzleHttp\Psr7\Utils;
use Psr\Http\Message\StreamInterface;

/** Collects an answer and stops the download as soon as it grows past the limit. */
class LimitedSink implements StreamInterface
{
    use StreamDecoratorTrait;

    public bool $full = false;

    private int $written = 0;

    private StreamInterface $stream;

    public function __construct(private readonly int $limit)
    {
        $this->stream = Utils::streamFor('');
    }

    public function write($string): int
    {
        $this->written += strlen($string);

        if ($this->written > $this->limit) {
            $this->full = true;

            return 0; // curl reads this as "stop"
        }

        return $this->stream->write($string);
    }
}

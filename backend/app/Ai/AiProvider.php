<?php

namespace App\Ai;

interface AiProvider
{
    public function name(): string;

    /** @throws AiException */
    public function complete(AiRequest $request): AiResult;

    /**
     * Sends each piece of text to $onText as it arrives, then returns the whole answer.
     *
     * @param  callable(string): void  $onText
     *
     * @throws AiException
     */
    public function stream(AiRequest $request, callable $onText): AiResult;
}

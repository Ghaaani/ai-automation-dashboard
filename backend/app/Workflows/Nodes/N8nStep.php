<?php

namespace App\Workflows\Nodes;

use App\Outbound\OutboundException;
use App\Services\N8nSender;
use App\Workflows\StepContext;
use App\Workflows\StepFailure;
use App\Workflows\StepResult;

class N8nStep implements StepHandler
{
    public function __construct(private readonly N8nSender $sender) {}

    public function run(StepContext $context): StepResult
    {
        $connection = $context->user->connections()->find($context->config['connection_id'] ?? 0);

        if ($connection === null) {
            throw new StepFailure('The n8n connection this step uses was deleted.');
        }

        $payload = $context->rows('fields');

        try {
            $answer = $this->sender->send($connection, $payload, "{$context->run->id}-{$context->step->node_id}");
        } catch (OutboundException $e) {
            throw new StepFailure($e->getMessage(), $e->retryable);
        }

        HttpStep::failOnStatus($answer['status'], $connection->name);
        $connection->forceFill(['last_ok_at' => now()])->save();

        return StepResult::done($answer, ['connection' => $connection->name, 'fields' => (object) $payload], "{$connection->name} answered {$answer['status']}");
    }
}

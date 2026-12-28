<?php

namespace App\Workflows\Nodes;

use App\Services\Notifier;
use App\Workflows\NodeType;
use App\Workflows\StepContext;
use App\Workflows\StepResult;
use LogicException;

/** The steps that need no outside help: Start, Write text, Wait, Notify me and Result. */
class SimpleSteps implements StepHandler
{
    public function __construct(private readonly Notifier $notifier) {}

    public function run(StepContext $context): StepResult
    {
        return match (NodeType::from($context->step->type)) {
            NodeType::Start => StepResult::done($context->run->input ?? []),
            NodeType::Text => StepResult::done(['text' => $context->text('text')]),
            NodeType::Wait => $this->wait($context),
            NodeType::Notify => $this->notify($context),
            NodeType::Result => StepResult::done($context->rows('fields')),
            default => throw new LogicException("No handler for {$context->step->type}."),
        };
    }

    private function wait(StepContext $context): StepResult
    {
        $seconds = (int) $context->config['seconds'];

        // available_at is set by the first visit, so a second visit means that the time is up.
        return $context->step->available_at === null
            ? StepResult::waitFor($seconds)
            : StepResult::done(['seconds' => $seconds], ['seconds' => $seconds]);
    }

    private function notify(StepContext $context): StepResult
    {
        $title = $context->text('title');
        $message = $context->text('message');

        $this->notifier->send($context->user, 'workflow', $title, $message, $context->run->id, "step:{$context->run->id}:{$context->step->node_id}");

        return StepResult::done(['title' => $title], ['title' => $title, 'message' => $message]);
    }
}

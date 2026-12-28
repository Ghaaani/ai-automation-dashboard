<?php

namespace App\Workflows\Nodes;

use App\Workflows\StepContext;
use App\Workflows\StepFailure;
use App\Workflows\StepResult;
use App\Workflows\Template;

class ConditionStep implements StepHandler
{
    public function run(StepContext $context): StepResult
    {
        $left = $context->template->value((string) $context->config['left']);
        $right = $context->template->value((string) ($context->config['right'] ?? ''));
        $operator = (string) $context->config['operator'];

        $answer = self::compare($left, $operator, $right);

        return StepResult::done(
            ['answer' => $answer],
            ['left' => $left, 'operator' => $operator, 'right' => $right],
            'Answer: '.($answer ? 'yes' : 'no'),
        );
    }

    public static function compare(mixed $left, string $operator, mixed $right): bool
    {
        $a = mb_strtolower(trim(Template::toText($left)));
        $b = mb_strtolower(trim(Template::toText($right)));

        if (in_array($operator, ['greater_than', 'less_than'], true)) {
            if (! is_numeric($a) || ! is_numeric($b)) {
                throw new StepFailure("“{$a}” and “{$b}” cannot be compared as numbers.");
            }

            return $operator === 'greater_than' ? (float) $a > (float) $b : (float) $a < (float) $b;
        }

        return match ($operator) {
            'equals' => is_numeric($a) && is_numeric($b) ? (float) $a === (float) $b : $a === $b,
            'not_equals' => ! self::compare($left, 'equals', $right),
            'contains' => $b !== '' && str_contains($a, $b),
            'not_contains' => $b === '' || ! str_contains($a, $b),
            'is_empty' => $a === '' || $a === '[]',
            'is_not_empty' => ! ($a === '' || $a === '[]'),
            default => throw new StepFailure('This comparison does not exist.'),
        };
    }
}

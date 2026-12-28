<?php

namespace App\Workflows;

enum NodeType: string
{
    case Start = 'start';
    case Ai = 'ai';
    case Condition = 'condition';
    case Http = 'http';
    case N8n = 'n8n';
    case Text = 'text';
    case Wait = 'wait';
    case Notify = 'notify';
    case Result = 'result';

    public function label(): string
    {
        return match ($this) {
            self::Start => 'Start',
            self::Ai => 'Ask AI',
            self::Condition => 'Yes or no',
            self::Http => 'Call a web address',
            self::N8n => 'Send to n8n',
            self::Text => 'Write text',
            self::Wait => 'Wait',
            self::Notify => 'Notify me',
            self::Result => 'Result',
        };
    }
}

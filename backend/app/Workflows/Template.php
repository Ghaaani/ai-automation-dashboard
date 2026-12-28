<?php

namespace App\Workflows;

/**
 * Fills in {{step.field}} places. A value is put in as it is and never read again,
 * so text that comes from outside cannot smuggle in a place of its own.
 */
final class Template
{
    private const PLACE = '/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)*)\s*\}\}/';

    /** @var list<string> Places that had no value the last time something was filled in. */
    public array $missing = [];

    /** @param array<string, mixed> $values */
    public function __construct(private readonly array $values) {}

    /** @return list<string> */
    public static function places(string $text): array
    {
        preg_match_all(self::PLACE, $text, $m);

        return array_values(array_unique($m[1]));
    }

    public function text(string $template): string
    {
        return (string) preg_replace_callback(self::PLACE, fn (array $m) => self::toText($this->find($m[1])), $template);
    }

    /** Like text(), but a template that is one single place keeps the value's own type. */
    public function value(string $template): mixed
    {
        if (preg_match('/^\s*'.trim(self::PLACE, '/').'\s*$/', $template, $m)) {
            return $this->find($m[1]);
        }

        return $this->text($template);
    }

    public static function toText(mixed $value): string
    {
        return match (true) {
            $value === null => '',
            is_bool($value) => $value ? 'true' : 'false',
            is_scalar($value) => (string) $value,
            default => (string) json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        };
    }

    private function find(string $path): mixed
    {
        $value = $this->values;

        foreach (explode('.', $path) as $part) {
            if ($value instanceof SkippedValues) {
                return null;
            }
            if (! is_array($value) || ! array_key_exists($part, $value)) {
                $this->missing[] = $path;

                return null;
            }
            $value = $value[$part];
        }

        return $value instanceof SkippedValues ? null : $value;
    }
}

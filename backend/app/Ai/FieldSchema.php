<?php

namespace App\Ai;

/** The answer form of an AI step: named fields with a type. */
class FieldSchema
{
    public const TYPES = ['text', 'number', 'boolean', 'choice'];

    /**
     * @param  list<array<string, mixed>>  $fields
     * @return array<string, mixed>
     */
    public static function toJsonSchema(array $fields): array
    {
        $properties = [];

        foreach ($fields as $field) {
            $property = match ($field['type'] ?? 'text') {
                'number' => ['type' => 'number'],
                'boolean' => ['type' => 'boolean'],
                'choice' => ['type' => 'string', 'enum' => array_values($field['options'] ?? [])],
                default => ['type' => 'string'],
            };
            if (($field['description'] ?? '') !== '') {
                $property['description'] = $field['description'];
            }
            $properties[$field['name']] = $property;
        }

        return [
            'type' => 'object',
            'properties' => $properties,
            'required' => array_keys($properties),
            'additionalProperties' => false,
        ];
    }

    /**
     * Never trust the shape of an answer, not even with a schema: check it before later steps use it.
     *
     * @param  list<array<string, mixed>>  $fields
     * @return array<string, mixed>
     */
    public static function read(string $json, array $fields): array
    {
        $data = json_decode($json, true);

        if (! is_array($data)) {
            throw new AiException('The model did not answer in the form this step asks for.', 'bad_shape', true);
        }

        $clean = [];
        foreach ($fields as $field) {
            $value = $data[$field['name']] ?? null;
            $ok = match ($field['type'] ?? 'text') {
                'number' => is_int($value) || is_float($value),
                'boolean' => is_bool($value),
                'choice' => in_array($value, $field['options'] ?? [], true),
                default => is_string($value),
            };
            if (! $ok) {
                throw new AiException('The model gave no usable value for "'.$field['name'].'".', 'bad_shape', true);
            }
            $clean[$field['name']] = $value;
        }

        return $clean;
    }
}

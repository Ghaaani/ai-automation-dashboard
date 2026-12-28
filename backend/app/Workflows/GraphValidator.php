<?php

namespace App\Workflows;

use App\Ai\FieldSchema;
use App\Models\User;

/**
 * Checks a workflow before it may run. An "error" blocks the run, a "warning" does not.
 *
 * The front end has the same rules in src/features/workflows/validate.ts, so mistakes show while drawing.
 * Both are tested against contract/graphs.json. This one is the rule that counts.
 */
class GraphValidator
{
    public const OPERATORS = ['equals', 'not_equals', 'contains', 'not_contains', 'greater_than', 'less_than', 'is_empty', 'is_not_empty'];

    public const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

    /** What later steps can read from each kind of step. Null: any field, because the answer is not known before. */
    private const OUTPUTS = [
        'condition' => ['answer'],
        'http' => ['status', 'body'],
        'n8n' => ['status', 'body'],
        'text' => ['text'],
        'wait' => ['seconds'],
        'notify' => ['title'],
    ];

    /** @var list<array{level: string, code: string, node: ?string, message: string}> */
    private array $issues = [];

    /**
     * @param  array<string, mixed>  $data
     * @param  array{prompts: array<int, list<int>>, connections: list<int>}  $owned  what the user may refer to
     * @return list<array{level: string, code: string, node: ?string, message: string}>
     */
    public function check(array $data, array $owned): array
    {
        $this->issues = [];
        $graph = new Graph($data);

        $this->checkShape($data, $graph);
        $this->checkLines($graph);

        $order = $graph->order();
        $looped = array_values(array_diff(array_keys($graph->nodes), $order));
        if ($looped !== []) {
            $names = implode(', ', array_map(fn ($id) => '“'.$graph->label((string) $id).'”', $looped));
            $this->error('loop', "The lines go round in a loop, so the run would never end. Look at {$names}.", (string) $looped[0]);
        }

        foreach ($graph->nodes as $id => $node) {
            $this->checkStep($graph, (string) $id, $owned);
            $this->checkPlaces($graph, (string) $id, $looped === []);
        }

        return $this->issues;
    }

    /** @param list<array{level: string}> $issues */
    public static function blocks(array $issues): bool
    {
        return in_array('error', array_column($issues, 'level'), true);
    }

    /** @return array{prompts: array<int, list<int>>, connections: list<int>} */
    public static function ownedBy(User $user): array
    {
        return [
            'prompts' => $user->prompts()->where('latest_version', '>', 0)->with('versions:id,prompt_id,number')->get()
                ->mapWithKeys(fn ($p) => [$p->id => $p->versions->pluck('number')->all()])->all(),
            'connections' => $user->connections()->pluck('id')->all(),
        ];
    }

    /** @param array<string, mixed> $data */
    private function checkShape(array $data, Graph $graph): void
    {
        $limits = config('dashboard.runs');

        if (count($data['nodes'] ?? []) > $limits['max_nodes'] || count($data['edges'] ?? []) > $limits['max_edges']) {
            $this->error('too_big', "A workflow can have {$limits['max_nodes']} steps and {$limits['max_edges']} lines at most.");
        }

        if (count($graph->nodes) !== count($data['nodes'] ?? [])) {
            $this->error('same_id', 'Two steps have the same id.');
        }

        $starts = array_filter($graph->nodes, fn ($n) => $n['type'] === 'start');
        if ($starts === []) {
            $this->error('no_start', 'Add a Start step. A run begins there.');
        } elseif (count($starts) > 1) {
            $this->error('many_starts', 'Keep one Start step. This workflow has '.count($starts).'.', (string) array_key_last($starts));
        }

        if (count($graph->nodes) - count($starts) === 0) {
            $this->error('only_start', 'Add at least one step after Start.');
        } elseif (! in_array('result', array_column($graph->nodes, 'type'), true)) {
            $this->warning('no_result', 'There is no Result step, so the run will not give anything back.');
        }
    }

    private function checkLines(Graph $graph): void
    {
        $seen = [];

        foreach ($graph->edges as $edge) {
            $source = $graph->nodes[$edge['source']] ?? null;
            $target = $graph->nodes[$edge['target']] ?? null;

            if ($source === null || $target === null) {
                $this->error('loose_line', 'A line leads to a step that no longer exists.');

                continue;
            }

            $key = "{$edge['source']}>{$edge['target']}>{$edge['branch']}";
            if (isset($seen[$key])) {
                $this->error('double_line', "Two lines go from “{$graph->label($edge['source'])}” to “{$graph->label($edge['target'])}”.", $edge['source']);
            }
            $seen[$key] = true;

            if ($target['type'] === 'start') {
                $this->error('into_start', 'Nothing can lead into Start.', $edge['target']);
            }
            if ($source['type'] === 'result') {
                $this->error('after_result', 'Result is the end of a path, so no line can leave it.', $edge['source']);
            }
            $isBranch = in_array($edge['branch'], ['yes', 'no'], true);
            if (($source['type'] === 'condition') !== $isBranch) {
                $this->error('wrong_branch', "A line from “{$graph->label($edge['source'])}” is not on a valid exit.", $edge['source']);
            }
        }

        foreach ($graph->nodes as $id => $node) {
            $id = (string) $id;
            if ($node['type'] !== 'start' && $graph->into($id) === []) {
                $this->error('not_connected', "“{$graph->label($id)}” is not connected, so it would never run.", $id);
            }
            if ($node['type'] === 'condition') {
                $branches = array_column($graph->outOf($id), 'branch');
                if ($branches === []) {
                    $this->error('no_branch', "“{$graph->label($id)}” leads nowhere. Connect Yes, No or both.", $id);
                } elseif (count(array_unique($branches)) === 1) {
                    $other = $branches[0] === 'yes' ? 'No' : 'Yes';
                    $this->warning('one_branch', "Nothing happens when “{$graph->label($id)}” answers {$other}.", $id);
                }
            }
        }
    }

    /** @param array{prompts: array<int, list<int>>, connections: list<int>} $owned */
    private function checkStep(Graph $graph, string $id, array $owned): void
    {
        $config = $graph->config($id);
        $label = $graph->label($id);
        $filled = fn (string $key) => trim((string) ($config[$key] ?? '')) !== '';

        switch ($graph->nodes[$id]['type']) {
            case 'start':
                $this->checkNames($config['fields'] ?? [], $id, $label);
                break;

            case 'ai':
                if (! empty($config['prompt_id'])) {
                    $versions = $owned['prompts'][(int) $config['prompt_id']] ?? null;
                    if ($versions === null) {
                        $this->error('no_prompt', "“{$label}” uses a prompt that is gone or has no published version.", $id);
                    } elseif (! empty($config['prompt_version']) && ! in_array((int) $config['prompt_version'], $versions, true)) {
                        $this->error('no_prompt_version', "“{$label}” uses a prompt version that does not exist.", $id);
                    }
                } elseif (! $filled('prompt')) {
                    $this->error('no_question', "Write what “{$label}” should ask, or choose a prompt from the library.", $id);
                }
                if (($config['answer'] ?? 'text') === 'fields') {
                    if (($config['fields'] ?? []) === []) {
                        $this->error('no_fields', "“{$label}” should answer with fields, but none are named.", $id);
                    }
                    $this->checkNames($config['fields'] ?? [], $id, $label);
                    foreach ($config['fields'] ?? [] as $field) {
                        if (($field['type'] ?? '') === 'choice' && count(array_filter($field['options'] ?? [], fn ($o) => trim((string) $o) !== '')) < 2) {
                            $this->error('few_options', "Give “{$field['name']}” at least two choices.", $id);
                        }
                        if (! in_array($field['type'] ?? 'text', FieldSchema::TYPES, true)) {
                            $this->error('bad_type', "“{$field['name']}” has a type that does not exist.", $id);
                        }
                    }
                }
                break;

            case 'condition':
                if (! $filled('left')) {
                    $this->error('no_left', "Choose what “{$label}” should look at.", $id);
                }
                if (! in_array($config['operator'] ?? null, self::OPERATORS, true)) {
                    $this->error('no_operator', "Choose how “{$label}” should compare.", $id);
                } elseif (! in_array($config['operator'], ['is_empty', 'is_not_empty'], true) && ! $filled('right')) {
                    $this->error('no_right', "“{$label}” has nothing to compare with.", $id);
                }
                break;

            case 'http':
                if (! preg_match('#^https?://[^\s/]+#i', trim((string) ($config['url'] ?? '')))) {
                    $this->error('no_url', "“{$label}” needs a full web address that starts with https://.", $id);
                } elseif (preg_match('#^https?://[^/?\#]*\{\{#i', (string) $config['url'])) {
                    $this->error('open_host', "The site “{$label}” calls must be fixed. Use {{…}} only after the first slash.", $id);
                }
                if (! in_array($config['method'] ?? 'GET', self::METHODS, true)) {
                    $this->error('no_method', "“{$label}” uses a method that does not exist.", $id);
                }
                break;

            case 'n8n':
                if (! in_array((int) ($config['connection_id'] ?? 0), $owned['connections'], true)) {
                    $this->error('no_connection', "Choose an n8n connection for “{$label}”. You can add one in Settings.", $id);
                }
                break;

            case 'text':
                if (! $filled('text')) {
                    $this->error('no_text', "“{$label}” is empty.", $id);
                }
                break;

            case 'wait':
                $seconds = $config['seconds'] ?? null;
                $max = config('dashboard.runs.max_wait_seconds');
                if (! is_numeric($seconds) || $seconds < 1 || $seconds > $max) {
                    $this->error('bad_wait', "“{$label}” can wait from 1 to {$max} seconds.", $id);
                }
                break;

            case 'notify':
                if (! $filled('title')) {
                    $this->error('no_title', "Write a title for “{$label}”.", $id);
                }
                break;

            case 'result':
                if (($config['fields'] ?? []) === []) {
                    $this->error('empty_result', "Name at least one thing that “{$label}” gives back.", $id);
                }
                $this->checkNames($config['fields'] ?? [], $id, $label);
                break;
        }
    }

    /** Every {{place}} must point to a step that comes earlier, and to a field that step has. */
    private function checkPlaces(Graph $graph, string $id, bool $noLoop): void
    {
        $before = $noLoop ? $graph->ancestors($id) : $graph->nodes;
        $label = $graph->label($id);

        foreach (self::placesIn($graph->config($id)) as $place) {
            $parts = explode('.', $place);
            $first = $parts[0];

            if (! isset($graph->nodes[$first])) {
                $this->error('unknown_place', "“{$label}” uses {{{$place}}}, but there is no step called {$first}.", $id);

                continue;
            }
            if (! isset($before[$first])) {
                $this->error('later_place', "“{$label}” uses {{{$place}}}, but “{$graph->label($first)}” does not come before it.", $id);

                continue;
            }

            $fields = $this->fieldsOf($graph, $first);
            if (isset($parts[1]) && ! in_array($parts[1], $fields, true)) {
                $this->error('unknown_field', "“{$label}” uses {{{$place}}}, but “{$graph->label($first)}” has no field called {$parts[1]}.", $id);
            }
        }
    }

    /** @return list<string> */
    private function fieldsOf(Graph $graph, string $id): array
    {
        $config = $graph->config($id);

        return match ($graph->nodes[$id]['type']) {
            'start', 'result' => array_column($config['fields'] ?? [], 'name'),
            'ai' => ($config['answer'] ?? 'text') === 'fields' ? array_column($config['fields'] ?? [], 'name') : ['text'],
            default => self::OUTPUTS[$graph->nodes[$id]['type']] ?? [],
        };
    }

    /** @return list<string> */
    private static function placesIn(mixed $config): array
    {
        $places = [];
        if (is_array($config)) {
            array_walk_recursive($config, function ($value) use (&$places) {
                if (is_string($value)) {
                    $places = [...$places, ...Template::places($value)];
                }
            });
        }

        return array_values(array_unique($places));
    }

    /** @param list<array<string, mixed>> $fields */
    private function checkNames(array $fields, string $id, string $label): void
    {
        $names = array_map(fn ($f) => (string) ($f['name'] ?? ''), $fields);

        foreach ($names as $name) {
            if (! preg_match('/^[a-zA-Z_][a-zA-Z0-9_]{0,39}$/', $name)) {
                $this->error('bad_name', $name === ''
                    ? "A field of “{$label}” has no name."
                    : "“{$name}” in “{$label}” is not a usable name. Use letters, numbers and _, and start with a letter.", $id);

                return;
            }
        }
        if (count($names) !== count(array_unique($names))) {
            $this->error('same_name', "Two fields of “{$label}” have the same name.", $id);
        }
    }

    private function error(string $code, string $message, ?string $node = null): void
    {
        $this->issues[] = ['level' => 'error', 'code' => $code, 'node' => $node, 'message' => $message];
    }

    private function warning(string $code, string $message, ?string $node = null): void
    {
        $this->issues[] = ['level' => 'warning', 'code' => $code, 'node' => $node, 'message' => $message];
    }
}

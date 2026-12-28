<?php

namespace App\Workflows;

/** A read-only view of a workflow's steps ("nodes") and lines ("edges"). */
final class Graph
{
    /** @var array<string, array<string, mixed>> */
    public readonly array $nodes;

    /** @var list<array{id: string, source: string, target: string, branch: ?string}> */
    public readonly array $edges;

    /** @param array<string, mixed> $data */
    public function __construct(array $data)
    {
        $nodes = [];
        foreach ($data['nodes'] ?? [] as $node) {
            $nodes[$node['id']] = $node;
        }
        $this->nodes = $nodes;
        $this->edges = array_map(fn (array $e) => [
            'id' => (string) $e['id'],
            'source' => (string) $e['source'],
            'target' => (string) $e['target'],
            'branch' => $e['branch'] ?? null,
        ], array_values($data['edges'] ?? []));
    }

    /** @return list<array{id: string, source: string, target: string, branch: ?string}> */
    public function into(string $id): array
    {
        return array_values(array_filter($this->edges, fn ($e) => $e['target'] === $id));
    }

    /** @return list<array{id: string, source: string, target: string, branch: ?string}> */
    public function outOf(string $id): array
    {
        return array_values(array_filter($this->edges, fn ($e) => $e['source'] === $id));
    }

    public function label(string $id): string
    {
        $node = $this->nodes[$id] ?? [];

        return trim((string) ($node['label'] ?? '')) ?: (NodeType::tryFrom((string) ($node['type'] ?? ''))?->label() ?? $id);
    }

    /** @return array<string, mixed> */
    public function config(string $id): array
    {
        return (array) ($this->nodes[$id]['config'] ?? []);
    }

    /** Every step that comes before this one, however far back. @return array<string, true> */
    public function ancestors(string $id): array
    {
        $seen = [];
        $todo = [$id];
        while ($todo !== []) {
            foreach ($this->into((string) array_pop($todo)) as $edge) {
                if (! isset($seen[$edge['source']])) {
                    $seen[$edge['source']] = true;
                    $todo[] = $edge['source'];
                }
            }
        }

        return $seen;
    }

    /**
     * An order in which every step comes after the steps it depends on.
     * Steps that are part of a loop are missing from it.
     *
     * @return list<string>
     */
    public function order(): array
    {
        $waitingFor = array_fill_keys(array_keys($this->nodes), 0);
        foreach ($this->edges as $edge) {
            if (isset($waitingFor[$edge['target']], $this->nodes[$edge['source']])) {
                $waitingFor[$edge['target']]++;
            }
        }

        $ready = array_keys(array_filter($waitingFor, fn ($n) => $n === 0));
        $order = [];
        while ($ready !== []) {
            $id = (string) array_shift($ready);
            $order[] = $id;
            foreach ($this->outOf($id) as $edge) {
                if (isset($waitingFor[$edge['target']]) && --$waitingFor[$edge['target']] === 0) {
                    $ready[] = $edge['target'];
                }
            }
        }

        return $order;
    }
}

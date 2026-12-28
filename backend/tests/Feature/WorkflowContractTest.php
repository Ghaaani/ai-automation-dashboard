<?php

namespace Tests\Feature;

use App\Workflows\GraphValidator;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** The same cases run in the front end (src/demo/contract.test.ts). */
class WorkflowContractTest extends TestCase
{
    public static function graphs(): array
    {
        $file = self::contract('graphs.json');

        return collect($file['cases'])->mapWithKeys(fn ($c) => [$c['name'] => [$c['graph'], $c['codes'], $file['owned']]])->all();
    }

    #[DataProvider('graphs')]
    public function test_the_checker_finds_exactly_these_problems(array $graph, array $codes, array $owned): void
    {
        $found = array_column((new GraphValidator)->check($graph, $owned), 'code');
        sort($found);
        sort($codes);

        $this->assertSame($codes, array_values(array_unique($found)));
    }

    public static function runs(): array
    {
        return collect(self::contract('runs.json'))->mapWithKeys(fn ($c) => [$c['name'] => [$c]])->all();
    }

    #[DataProvider('runs')]
    public function test_a_run_ends_like_this(array $case): void
    {
        $user = $this->signIn();
        $run = $this->runNow($this->workflow($user, $case['graph']), $case['input']);

        $this->assertSame($case['status'], $run->status->value);
        $this->assertEquals($case['steps'], $run->steps->mapWithKeys(fn ($s) => [$s->node_id => $s->status->value])->all());
        $this->assertEquals($case['output'], $run->output);
    }

    public function test_every_starter_is_ready_to_run(): void
    {
        foreach (self::contract('starters.json') as $starter) {
            $graph = $starter['graph'];
            foreach ($graph['nodes'] as &$node) {
                if ($node['type'] === 'n8n') {
                    $node['config']['connection_id'] = 3;
                }
            }
            $this->assertSame([], (new GraphValidator)->check($graph, ['prompts' => [], 'connections' => [3]]), $starter['key']);
        }
    }
}

<?php

namespace Tests;

use App\Models\Run;
use App\Models\User;
use App\Models\Workflow;
use App\Outbound\OutboundGuard;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;

abstract class TestCase extends BaseTestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // No test may reach the network. A call without a stand-in answer fails the test.
        Http::preventStrayRequests();
        config(['dashboard.ai.mode' => 'demo', 'dashboard.ai.demo_word_delay_ms' => 0, 'dashboard.ai.openai.key' => null]);
        $this->names(['api.example.com' => ['93.184.216.34'], 'n8n.example.com' => ['93.184.216.35'], 'inside.example.com' => ['10.0.0.8']]);
    }

    /** Stand-in for the domain name system. @param array<string, list<string>> $names */
    protected function names(array $names): void
    {
        $this->app->instance(OutboundGuard::class, new OutboundGuard(fn (string $host) => $names[$host] ?? []));
    }

    protected function signIn(?User $user = null): User
    {
        $user ??= User::factory()->create();
        Sanctum::actingAs($user);

        return $user;
    }

    /** @return array<string, mixed> */
    protected static function contract(string $file): array
    {
        return json_decode((string) file_get_contents(__DIR__.'/../../contract/'.$file), true, flags: JSON_THROW_ON_ERROR);
    }

    /**
     * @param  list<array{0: string, 1: string, 2?: array<string, mixed>}>  $steps
     * @param  list<array{0: string, 1: string, 2?: string}>  $lines
     * @return array<string, mixed>
     */
    protected static function graph(array $steps, array $lines): array
    {
        return [
            'nodes' => array_map(fn ($s) => ['id' => $s[0], 'type' => $s[1], 'label' => ucfirst($s[0]), 'position' => ['x' => 0, 'y' => 0], 'config' => $s[2] ?? []], $steps),
            'edges' => array_map(fn ($l) => ['id' => implode('-', $l), 'source' => $l[0], 'target' => $l[1], 'branch' => $l[2] ?? null], $lines),
        ];
    }

    /** Start, one step, Result. @param array<string, mixed> $config @return array<string, mixed> */
    protected static function oneStep(string $type, array $config, string $answer = ''): array
    {
        return self::graph([
            ['start', 'start', ['fields' => [['name' => 'message', 'type' => 'text', 'required' => false]]]],
            ['step', $type, $config],
            ['result', 'result', ['fields' => [['name' => 'answer', 'value' => $answer]]]],
        ], [['start', 'step'], ['step', 'result']]);
    }

    /** @param array<string, mixed> $graph */
    protected function workflow(User $user, array $graph, string $name = 'Test workflow'): Workflow
    {
        return $user->workflows()->create(['name' => $name, 'graph' => $graph])->refresh();
    }

    protected function runNow(Workflow $workflow, array $input = []): Run
    {
        $id = $this->postJson("/api/v1/workflows/{$workflow->id}/runs", ['input' => $input])->assertCreated()->json('data.id');

        return Run::query()->with(['steps', 'events'])->findOrFail($id);
    }
}

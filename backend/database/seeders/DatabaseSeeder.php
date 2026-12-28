<?php

namespace Database\Seeders;

use App\Models\User;
use App\Workflows\RunStarter;
use Illuminate\Database\Seeder;
use Illuminate\Support\Str;

/**
 * One sample account with prompts, workflows and a few real runs, to look around on your own computer.
 * The texts are the same ones the front end offers as examples and the online demo shows.
 */
class DatabaseSeeder extends Seeder
{
    private const EMAIL = 'sample@example.com';

    public function run(RunStarter $starter): void
    {
        if (app()->isProduction()) {
            $this->command?->error('Sample data does not belong on a production server. Nothing was added.');

            return;
        }

        if (User::query()->where('email', self::EMAIL)->exists()) {
            $this->command?->info('The sample account is already there. Nothing was added.');

            return;
        }

        // Runs happen right here instead of in the queue, and only with the free demo answers.
        config(['queue.default' => 'sync', 'dashboard.ai.mode' => 'demo']);

        $password = Str::password(16, symbols: false);
        $user = User::query()->create(['name' => 'Sample', 'email' => self::EMAIL, 'password' => $password]);

        $reply = $this->prompts($user);
        $this->workflows($user, $reply, $starter);

        $this->command?->info('Sign in with '.self::EMAIL.' and this password. It is shown only now:');
        $this->command?->line("  {$password}");
    }

    /** @return int the id of the first prompt */
    private function prompts(User $user): int
    {
        $first = 0;

        foreach ($this->read('prompts') as $sample) {
            $latest = end($sample['versions']) ?: ['system' => '', 'body' => ''];
            $prompt = $user->prompts()->create([
                'title' => $sample['title'],
                'description' => $sample['description'],
                'is_favorite' => $sample['is_favorite'],
                'category_id' => $user->categories()->firstOrCreate(['name' => $sample['category']])->id,
                'draft_system' => $latest['system'],
                'draft_body' => $sample['draft'] ?? $latest['body'],
            ]);
            $prompt->tags()->sync(array_map(fn (string $name) => $user->tags()->firstOrCreate(['name' => $name])->id, $sample['tags']));

            foreach ($sample['versions'] as $i => $version) {
                $prompt->versions()->forceCreate([...$version, 'number' => $i + 1]);
            }
            $prompt->forceFill(['latest_version' => count($sample['versions'])])->save();
            $first = $first ?: $prompt->id;
        }

        return $first;
    }

    private function workflows(User $user, int $reply, RunStarter $starter): void
    {
        foreach ($this->read('starters') as $sample) {
            foreach ($sample['graph']['nodes'] as &$node) {
                if ($node['id'] === 'reply') {
                    $node['config'] = ['prompt_id' => $reply, 'prompt_version' => null, 'answer' => 'text', 'max_tokens' => 500, 'retries' => 2,
                        'variables' => [['name' => 'customer', 'value' => '{{start.customer}}'], ['name' => 'message', 'value' => '{{start.message}}']]];
                }
            }
            unset($node);

            $workflow = $user->workflows()->create(['name' => $sample['name'], 'description' => $sample['description'], 'graph' => $sample['graph']]);

            // Only this one needs nothing from the internet.
            if ($sample['key'] === 'sort-messages') {
                foreach (array_slice($this->read('messages'), 0, 5) as $message) {
                    $starter->start($workflow, $message, 'manual');
                }
            }
        }
    }

    /** @return list<array<string, mixed>> */
    private function read(string $name): array
    {
        return json_decode((string) file_get_contents(base_path("../contract/{$name}.json")), true, flags: JSON_THROW_ON_ERROR);
    }
}

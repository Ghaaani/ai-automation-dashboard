<?php

namespace Tests\Feature;

use App\Enums\RunStatus;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Tests\TestCase;

class SeederTest extends TestCase
{
    public function test_the_sample_account_has_prompts_workflows_and_finished_runs(): void
    {
        $this->seed(DatabaseSeeder::class);
        $user = User::query()->where('email', 'sample@example.com')->firstOrFail();

        $this->assertSame(4, $user->prompts()->count());
        $this->assertSame(3, $user->workflows()->count());
        $this->assertSame(5, $user->runs()->where('status', RunStatus::Succeeded->value)->count());
        $this->assertSame(0, $user->usage()->where('provider', '!=', 'demo')->count());

        $this->seed(DatabaseSeeder::class);
        $this->assertSame(1, User::query()->count());
    }

    public function test_it_adds_nothing_on_a_production_server(): void
    {
        $this->app->detectEnvironment(fn () => 'production');
        $this->artisan('db:seed', ['--force' => true]);

        $this->assertSame(0, User::query()->count());
    }
}

<?php

namespace Tests\Feature;

use App\Models\User;
use Tests\TestCase;

class AuthTest extends TestCase
{
    public function test_a_person_can_register_and_use_the_token(): void
    {
        $answer = $this->postJson('/api/v1/auth/register', ['name' => 'Ana', 'email' => ' Ana@Example.com ', 'password' => 'a-long-password'])
            ->assertCreated()->assertJsonPath('user.email', 'ana@example.com')->json();

        $this->withToken($answer['token'])->getJson('/api/v1/me')->assertOk()->assertJsonPath('data.name', 'Ana');
        $this->assertDatabaseMissing('users', ['password' => 'a-long-password']);
    }

    public function test_the_same_email_in_other_letters_is_refused(): void
    {
        User::factory()->create(['email' => 'ana@example.com']);

        $this->postJson('/api/v1/auth/register', ['name' => 'Ana', 'email' => 'ANA@example.com', 'password' => 'a-long-password'])
            ->assertUnprocessable()->assertJsonValidationErrors('email');
    }

    public function test_a_short_password_is_refused(): void
    {
        $this->postJson('/api/v1/auth/register', ['name' => 'Ana', 'email' => 'ana@example.com', 'password' => 'short'])
            ->assertUnprocessable()->assertJsonValidationErrors('password');
    }

    public function test_registration_can_be_closed(): void
    {
        config(['dashboard.registration_open' => false]);

        $this->postJson('/api/v1/auth/register', ['name' => 'Ana', 'email' => 'ana@example.com', 'password' => 'a-long-password'])->assertForbidden();
        $this->getJson('/api/v1/meta')->assertJsonPath('data.registration_open', false);
    }

    public function test_a_wrong_password_and_an_unknown_email_get_the_same_answer(): void
    {
        User::factory()->create(['email' => 'ana@example.com']);

        $wrong = $this->postJson('/api/v1/auth/login', ['email' => 'ana@example.com', 'password' => 'nope'])->assertUnprocessable();
        $unknown = $this->postJson('/api/v1/auth/login', ['email' => 'nobody@example.com', 'password' => 'nope'])->assertUnprocessable();

        $this->assertSame($wrong->json(), $unknown->json());
    }

    public function test_odd_values_do_not_break_the_login(): void
    {
        $this->postJson('/api/v1/auth/login', ['email' => ['a'], 'password' => ['b']])->assertUnprocessable();
        $this->postJson('/api/v1/auth/register', ['name' => ['a'], 'email' => ['b' => 1], 'password' => 5])->assertUnprocessable();
    }

    public function test_guessing_a_password_is_slowed_down(): void
    {
        User::factory()->create(['email' => 'ana@example.com']);
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/v1/auth/login', ['email' => 'ana@example.com', 'password' => 'nope'])->assertUnprocessable();
        }

        $this->postJson('/api/v1/auth/login', ['email' => 'ANA@example.com', 'password' => 'nope'])
            ->assertTooManyRequests()->assertJsonPath('code', 'slow_down')->assertHeader('Retry-After');
    }

    public function test_a_token_ends(): void
    {
        User::factory()->create(['email' => 'ana@example.com']);
        $token = $this->postJson('/api/v1/auth/login', ['email' => 'ana@example.com', 'password' => 'correct-horse'])->assertOk()->json('token');

        $this->travel(13)->hours();
        $this->withToken($token)->getJson('/api/v1/me')->assertUnauthorized();
    }

    public function test_signing_out_ends_this_token(): void
    {
        $token = User::factory()->create()->createToken('web')->plainTextToken;

        $this->withToken($token)->postJson('/api/v1/auth/logout')->assertNoContent();
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/v1/me')->assertUnauthorized();
    }

    public function test_a_new_password_signs_out_the_other_devices(): void
    {
        $user = User::factory()->create();
        $here = $user->createToken('web')->plainTextToken;
        $user->createToken('other');

        $this->withToken($here)->putJson('/api/v1/me/password', ['current_password' => 'wrong', 'password' => 'another-password'])
            ->assertUnprocessable()->assertJsonValidationErrors('current_password');
        $this->withToken($here)->putJson('/api/v1/me/password', ['current_password' => 'correct-horse', 'password' => 'another-password'])->assertNoContent();

        $this->assertSame(['web'], $user->tokens()->pluck('name')->all());
        $this->postJson('/api/v1/auth/login', ['email' => $user->email, 'password' => 'another-password'])->assertOk();
    }

    public function test_deleting_the_account_takes_everything_with_it(): void
    {
        $user = $this->signIn();
        $this->runNow($this->workflow($user, self::oneStep('text', ['text' => 'x'])));

        $this->deleteJson('/api/v1/me', ['password' => 'wrong'])->assertUnprocessable();
        $this->deleteJson('/api/v1/me', ['password' => 'correct-horse'])->assertNoContent();

        foreach (['users', 'workflows', 'runs', 'run_steps', 'run_events', 'notifications'] as $table) {
            $this->assertDatabaseCount($table, 0);
        }
    }

    public function test_only_known_settings_are_saved(): void
    {
        $this->signIn();

        $this->patchJson('/api/v1/me', ['settings' => ['daily_token_limit' => 500]])->assertOk()->assertJsonPath('data.settings.daily_token_limit', 500);
        $this->patchJson('/api/v1/me', ['settings' => ['is_admin' => true]])->assertUnprocessable();
        $this->patchJson('/api/v1/me', ['settings' => ['default_model' => 'made-up']])->assertUnprocessable();
    }

    public function test_a_visitor_gets_a_clear_answer_and_not_an_error_page(): void
    {
        foreach (['me', 'dashboard', 'prompts', 'workflows', 'runs', 'usage', 'chats', 'connections', 'ai-key', 'notifications'] as $path) {
            $this->get("/api/v1/{$path}")->assertUnauthorized()->assertJsonStructure(['message']);
        }
        $this->get('/api/v1/nothing-here')->assertNotFound()->assertExactJson(['message' => 'Not found.', 'code' => 'not_found']);
    }

    public function test_answers_carry_the_safety_headers(): void
    {
        $this->getJson('/api/v1/meta')->assertHeader('X-Content-Type-Options', 'nosniff')->assertHeader('Cache-Control', 'no-store, private');
    }
}

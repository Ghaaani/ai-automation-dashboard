<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\UserResource;
use App\Models\User;
use App\Support\ApiProblem;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

class AuthController extends Controller
{
    public function register(Request $request): JsonResponse
    {
        if (! config('dashboard.registration_open')) {
            throw new ApiProblem('New accounts are closed on this server.', 403, 'registration_closed');
        }

        $request->merge(['email' => $this->email($request)]);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'email' => ['required', 'string', 'email:rfc', 'max:190', Rule::unique('users')],
            'password' => ['required', 'string', 'max:200', Password::min(10)],
        ], ['email.unique' => 'There is already an account with this email.']);

        return $this->signIn(User::query()->create($data), false, 201);
    }

    public function login(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'max:190'],
            'password' => ['required', 'string', 'max:200'],
            'remember' => ['boolean'],
        ]);

        $user = User::query()->where('email', $this->email($request))->first();

        // Compare with a dummy hash when there is no such user, so the answer takes equally long.
        $hash = $user->password ?? '$2y$12$ZmFrZXNhbHRmYWtlc2FsdOJb7cQmB9W2kqgR0i3oB5mV6n1c8yW2W';
        $ok = password_verify($data['password'], $hash);

        if ($user === null || ! $ok) {
            throw new ApiProblem('Email or password is not right.', 422, 'wrong_login', [
                'errors' => ['email' => ['Email or password is not right.']],
            ]);
        }

        return $this->signIn($user, $request->boolean('remember'));
    }

    public function logout(Request $request): Response
    {
        $request->user()->currentAccessToken()->delete();

        return response()->noContent();
    }

    public function me(Request $request): UserResource
    {
        return new UserResource($request->user());
    }

    public function update(Request $request): UserResource
    {
        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:80'],
            'settings' => ['sometimes', 'array:daily_token_limit,default_model,notify_on_success'],
            'settings.daily_token_limit' => ['integer', 'min:0', 'max:'.config('dashboard.ai.max_daily_token_limit')],
            'settings.default_model' => ['string', Rule::in(array_keys(config('dashboard.ai.models')))],
            'settings.notify_on_success' => ['boolean'],
        ]);

        $user = $request->user();
        $user->forceFill([
            'name' => $data['name'] ?? $user->name,
            'settings' => [...($user->settings ?? []), ...($data['settings'] ?? [])],
        ])->save();

        return new UserResource($user);
    }

    public function password(Request $request): Response
    {
        $data = $request->validate([
            'current_password' => ['required', 'string', 'max:200'],
            'password' => ['required', 'string', 'max:200', Password::min(10)],
        ]);
        $user = $request->user();
        $this->confirm($user, $data['current_password'], 'current_password');

        $user->update(['password' => $data['password']]);
        // Whoever else is signed in with the old password is signed out.
        $user->tokens()->whereKeyNot($user->currentAccessToken()->getKey())->delete();

        return response()->noContent();
    }

    public function destroy(Request $request): Response
    {
        $request->validate(['password' => ['required', 'string', 'max:200']]);
        $user = $request->user();
        $this->confirm($user, $request->string('password')->toString(), 'password');

        $user->tokens()->delete();
        $user->delete(); // everything else goes with it, by foreign key

        return response()->noContent();
    }

    private function confirm(User $user, string $password, string $field): void
    {
        if (! Hash::check($password, $user->password)) {
            throw new ApiProblem('This is not your current password.', 422, 'wrong_password', [
                'errors' => [$field => ['This is not your current password.']],
            ]);
        }
    }

    private function signIn(User $user, bool $remember, int $status = 200): JsonResponse
    {
        $hours = (int) config($remember ? 'dashboard.token_hours_remembered' : 'dashboard.token_hours');
        $expires = now()->addHours($hours);

        return response()->json([
            'token' => $user->createToken('web', ['*'], $expires)->plainTextToken,
            'expires_at' => $expires->toIso8601String(),
            'user' => (new UserResource($user))->resolve(),
        ], $status);
    }

    private function email(Request $request): string
    {
        $email = $request->input('email');

        return is_string($email) ? mb_strtolower(trim($email)) : '';
    }
}

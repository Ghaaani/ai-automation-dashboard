<?php

namespace App\Http\Controllers\Api\V1;

use App\Ai\AiException;
use App\Ai\AiGateway;
use App\Ai\AiRequest;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\ApiProblem;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/** The user's own OpenAI key. It goes in, it is used, and it never comes out again. */
class AiKeyController extends Controller
{
    public function __construct(private readonly AiGateway $ai) {}

    public function show(Request $request): JsonResponse
    {
        return $this->status($request->user());
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'key' => ['required', 'string', 'min:20', 'max:300', 'regex:/^sk-[A-Za-z0-9_-]+$/'],
        ], ['key.regex' => 'An OpenAI key starts with sk- and has no spaces.']);

        $user = $request->user();
        $user->aiKey()->updateOrCreate([], [
            'secret' => $data['key'], 'last_four' => substr($data['key'], -4), 'checked_at' => null,
        ]);

        return $this->status($user->load('aiKey'));
    }

    /** Asks for a very short answer. It costs a few tokens, which are counted like any others. */
    public function check(Request $request): JsonResponse
    {
        $user = $request->user();

        if ($this->ai->providerFor($user)->name() === 'demo') {
            throw new ApiProblem('There is no key to check. Demo answers are on.', 409, 'demo');
        }

        try {
            $this->ai->ask($user, new AiRequest($user->setting('default_model'), '', [['role' => 'user', 'content' => 'Answer with the word OK.']], 200), 'check');
        } catch (AiException $e) {
            throw new ApiProblem($e->getMessage(), 422, $e->problem);
        }

        $user->aiKey?->update(['checked_at' => now()]);

        return $this->status($user);
    }

    public function destroy(Request $request): Response
    {
        $request->user()->aiKey()->delete();
        $request->user()->unsetRelation('aiKey');

        return response()->noContent();
    }

    private function status(User $user): JsonResponse
    {
        return response()->json(['data' => [
            'provider' => $this->ai->providerFor($user)->name(),
            'own_key' => $user->aiKey === null ? null : [
                'last_four' => $user->aiKey->last_four,
                'checked_at' => $user->aiKey->checked_at?->toIso8601String(),
            ],
            'tokens_today' => $this->ai->tokensToday($user),
        ]]);
    }
}

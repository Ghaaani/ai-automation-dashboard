<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Connection;
use App\Outbound\OutboundException;
use App\Outbound\OutboundGuard;
use App\Services\N8nSender;
use App\Support\ApiProblem;
use App\Support\Signature;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/** Addresses of n8n webhooks. They are stored encrypted, because knowing one is often enough to use it. */
class ConnectionController extends Controller
{
    public function __construct(private readonly OutboundGuard $guard) {}

    public function index(Request $request): JsonResponse
    {
        return response()->json(['data' => $request->user()->connections()->orderBy('name')->get()->map($this->present(...))]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request);
        $secret = Signature::newSecret();
        $connection = $request->user()->connections()->create([...$data, 'kind' => 'n8n', 'secret' => $secret]);

        return response()->json(['data' => [...$this->present($connection), 'secret' => $secret]], 201);
    }

    public function update(Request $request, int $connection): JsonResponse
    {
        $model = $this->find($request, $connection);
        $model->update($this->validated($request, $model));

        return response()->json(['data' => $this->present($model)]);
    }

    public function destroy(Request $request, int $connection): Response
    {
        $this->find($request, $connection)->delete();

        return response()->noContent();
    }

    /** Sends one small test message, so it starts the n8n workflow behind the address. */
    public function test(Request $request, int $connection, N8nSender $sender): JsonResponse
    {
        $model = $this->find($request, $connection);

        try {
            $answer = $sender->send($model, ['test' => true, 'sent_by' => 'AI Automation Dashboard'], 'test-'.Str::uuid());
        } catch (OutboundException $e) {
            throw new ApiProblem($e->getMessage(), 422, 'not_reached');
        }

        if ($answer['status'] >= 400) {
            throw new ApiProblem("n8n answered with error {$answer['status']}. Is the workflow active there?", 422, 'not_accepted');
        }

        $model->forceFill(['last_ok_at' => now()])->save();

        return response()->json(['data' => $this->present($model)]);
    }

    /** @return array<string, mixed> */
    private function validated(Request $request, ?Connection $current = null): array
    {
        $data = $request->validate([
            'name' => [$current ? 'sometimes' : 'required', 'required', 'string', 'max:80',
                Rule::unique('connections')->where('user_id', $request->user()->id)->ignore($current)],
            'url' => [$current ? 'sometimes' : 'required', 'required', 'string', 'max:2000'],
        ], ['name.unique' => 'You already have a connection with this name.']);

        if (isset($data['url'])) {
            try {
                $this->guard->check($data['url']);
            } catch (OutboundException $e) {
                throw new ApiProblem($e->getMessage(), 422, 'bad_url', ['errors' => ['url' => [$e->getMessage()]]]);
            }
        }

        return $data;
    }

    private function find(Request $request, int $id): Connection
    {
        return $request->user()->connections()->findOrFail($id);
    }

    /** @return array<string, mixed> */
    private function present(Connection $c): array
    {
        return [
            'id' => $c->id,
            'name' => $c->name,
            'host' => (string) parse_url($c->url, PHP_URL_HOST),
            'last_ok_at' => $c->last_ok_at?->toIso8601String(),
        ];
    }
}

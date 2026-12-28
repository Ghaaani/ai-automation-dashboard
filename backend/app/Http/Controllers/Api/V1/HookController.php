<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\HookDelivery;
use App\Models\Run;
use App\Models\Workflow;
use App\Models\WorkflowHook;
use App\Support\ApiProblem;
use App\Support\Signature;
use App\Workflows\RunStarter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Str;

class HookController extends Controller
{
    public function show(Request $request, int $workflow): JsonResponse
    {
        return response()->json(['data' => $this->present($this->workflow($request, $workflow)->hook)]);
    }

    /** Makes the webhook, or a new secret for it. The secret is shown in this answer only. */
    public function store(Request $request, int $workflow): JsonResponse
    {
        $secret = Signature::newSecret();
        $hook = $this->workflow($request, $workflow)->hook()->firstOrNew([], ['public_id' => (string) Str::uuid()]);
        $hook->fill(['secret' => $secret, 'enabled' => true])->save();

        return response()->json(['data' => [...$this->present($hook), 'secret' => $secret]], 201);
    }

    public function update(Request $request, int $workflow): JsonResponse
    {
        $data = $request->validate(['enabled' => ['required', 'boolean']]);
        $hook = $this->workflow($request, $workflow)->hook()->firstOrFail();
        $hook->update($data);

        return response()->json(['data' => $this->present($hook)]);
    }

    public function destroy(Request $request, int $workflow): Response
    {
        $this->workflow($request, $workflow)->hook()->delete();

        return response()->noContent();
    }

    /** Public. Another program starts a run here, and proves with a signature that it knows the secret. */
    public function receive(Request $request, string $publicId, RunStarter $starter): JsonResponse
    {
        $hook = WorkflowHook::query()->with('workflow.user')->where('public_id', $publicId)->where('enabled', true)->first();
        $timestamp = (string) $request->header('X-Timestamp');
        $body = $request->getContent();

        // One answer for "no such webhook" and "wrong signature", so that addresses cannot be tested.
        if ($hook === null
            || ! ctype_digit($timestamp)
            || ! Signature::matches($hook->secret, (int) $timestamp, $body, (string) $request->header('X-Signature'))) {
            throw new ApiProblem('The signature is not right.', 401, 'bad_signature');
        }

        if (abs(now()->getTimestamp() - (int) $timestamp) > config('dashboard.hooks.tolerance_seconds')) {
            throw new ApiProblem('This message is too old, or the clock of the sender is wrong.', 401, 'too_old');
        }

        $deliveryId = (string) $request->header('X-Delivery-Id');
        if (! preg_match('/^[A-Za-z0-9_:.-]{1,80}$/', $deliveryId)) {
            throw new ApiProblem('Send an X-Delivery-Id header with 1 to 80 letters, numbers or dashes. Use a new one for each message.', 422, 'no_delivery_id');
        }

        $input = json_decode($body === '' ? '{}' : $body, true);
        if (! is_array($input)) {
            throw new ApiProblem('The body should be a JSON object.', 422, 'bad_body');
        }

        $known = HookDelivery::query()->where('workflow_hook_id', $hook->id)->where('delivery_id', $deliveryId)->first();
        if ($known?->run_id !== null) {
            return $this->accepted(Run::query()->findOrFail($known->run_id), true);
        }

        // The key makes the run unique even when two copies of the message arrive at the same moment.
        ['run' => $run, 'created' => $created] = $starter->start($hook->workflow, $input, 'webhook', 'hook:'.$hook->id.':'.substr(hash('sha256', $deliveryId), 0, 40));

        HookDelivery::query()->insertOrIgnore([
            'workflow_hook_id' => $hook->id, 'delivery_id' => $deliveryId, 'run_id' => $run->id, 'created_at' => now(),
        ]);
        $hook->forceFill(['last_used_at' => now()])->save();

        return $this->accepted($run, ! $created);
    }

    private function accepted(Run $run, bool $repeated): JsonResponse
    {
        return response()->json(['data' => ['run_id' => $run->id, 'status' => $run->status->value, 'repeated' => $repeated]], $repeated ? 200 : 202);
    }

    private function workflow(Request $request, int $id): Workflow
    {
        return $request->user()->workflows()->findOrFail($id);
    }

    /** @return array<string, mixed>|null */
    private function present(?WorkflowHook $hook): ?array
    {
        return $hook === null ? null : [
            'url' => url("/api/v1/hooks/{$hook->public_id}"),
            'enabled' => $hook->enabled,
            'last_used_at' => $hook->last_used_at?->toIso8601String(),
        ];
    }
}

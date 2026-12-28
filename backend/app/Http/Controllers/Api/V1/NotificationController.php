<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class NotificationController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();

        return response()->json([
            'data' => $user->notifications()->latest('id')->limit(40)->get()->map(fn ($n) => [
                'id' => $n->id,
                'type' => $n->type,
                'title' => $n->title,
                'body' => $n->body,
                'run_id' => $n->run_id,
                'read' => $n->read_at !== null,
                'created_at' => $n->created_at->toIso8601String(),
            ]),
            'unread' => $user->notifications()->whereNull('read_at')->count(),
        ]);
    }

    /** Marks one as read, or all of them when no id is given. */
    public function read(Request $request): JsonResponse
    {
        $data = $request->validate(['id' => ['sometimes', 'integer']]);
        $user = $request->user();

        $user->notifications()->whereNull('read_at')
            ->when($data['id'] ?? null, fn ($q, $id) => $q->whereKey($id))
            ->update(['read_at' => now()]);

        return response()->json(['unread' => $user->notifications()->whereNull('read_at')->count()]);
    }
}

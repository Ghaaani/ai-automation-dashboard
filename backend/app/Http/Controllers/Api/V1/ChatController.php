<?php

namespace App\Http\Controllers\Api\V1;

use App\Ai\AiException;
use App\Ai\AiGateway;
use App\Ai\AiRequest;
use App\Http\Controllers\Controller;
use App\Models\ChatMessage;
use App\Models\ChatSession;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ChatController extends Controller
{
    public function __construct(private readonly AiGateway $ai) {}

    public function index(Request $request): JsonResponse
    {
        $page = $request->user()->chatSessions()->orderByDesc('updated_at')->orderByDesc('id')->paginate(30);

        return response()->json([
            'data' => collect($page->items())->map($this->present(...)),
            'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'total' => $page->total()],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'title' => ['nullable', 'string', 'max:120'],
            ...$this->rules(),
        ]);

        $chat = $request->user()->chatSessions()->create([
            'title' => $data['title'] ?? 'New chat',
            'model' => $data['model'] ?? $request->user()->setting('default_model'),
            'system' => $data['system'] ?? '',
        ]);

        return response()->json(['data' => [...$this->present($chat), 'messages' => []]], 201);
    }

    public function show(Request $request, int $chat): JsonResponse
    {
        $session = $this->find($request, $chat);

        return response()->json(['data' => [
            ...$this->present($session),
            'messages' => $session->messages->map($this->presentMessage(...)),
        ]]);
    }

    public function update(Request $request, int $chat): JsonResponse
    {
        $data = $request->validate(['title' => ['sometimes', 'required', 'string', 'max:120'], ...$this->rules()]);
        if (array_key_exists('system', $data)) {
            $data['system'] ??= '';
        }
        $session = $this->find($request, $chat);
        $session->update($data);

        return response()->json(['data' => $this->present($session)]);
    }

    public function destroy(Request $request, int $chat): Response
    {
        $this->find($request, $chat)->delete();

        return response()->noContent();
    }

    /**
     * Saves the question, then sends the answer piece by piece as server-sent events:
     * "message" (the saved question), "text" (a piece), then "done" or "problem".
     */
    public function send(Request $request, int $chat): StreamedResponse
    {
        $data = $request->validate(['content' => ['required', 'string', 'max:12000']]);
        $session = $this->find($request, $chat);
        $user = $request->user();

        $question = $session->messages()->create(['role' => 'user', 'content' => $data['content']]);
        if ($session->title === 'New chat') {
            $session->title = Str::limit(trim((string) preg_replace('/\s+/', ' ', $data['content'])), 60);
        }
        $session->touch();

        return response()->stream(function () use ($session, $user, $question) {
            // Keep going when the browser leaves, so that the answer and its cost are still saved.
            ignore_user_abort(true);
            set_time_limit(150);

            $this->emit('message', $this->presentMessage($question));
            $text = '';

            try {
                $result = $this->ai->ask(
                    $user,
                    new AiRequest($session->model, $session->system, $this->history($session), 1500),
                    source: 'chat',
                    onText: function (string $piece) use (&$text) {
                        $text .= $piece;
                        $this->emit('text', ['text' => $piece]);
                    },
                );
                $answer = $session->messages()->create([
                    'role' => 'assistant',
                    'content' => $result->text,
                    'status' => $result->cutShort ? 'cut_short' : 'complete',
                    'provider' => $result->provider,
                    'input_tokens' => $result->inputTokens,
                    'output_tokens' => $result->outputTokens,
                ]);
                $this->emit('done', ['message' => $this->presentMessage($answer), 'chat' => $this->present($session)]);
            } catch (AiException $e) {
                $failed = $session->messages()->create([
                    'role' => 'assistant', 'content' => $text, 'status' => 'failed', 'error' => $e->getMessage(),
                ]);
                $this->emit('problem', ['message' => $this->presentMessage($failed), 'chat' => $this->present($session)]);
            }
        }, 200, [
            'Content-Type' => 'text/event-stream',
            'Cache-Control' => 'no-store',
            'X-Accel-Buffering' => 'no',
        ]);
    }

    /** The newest messages that fit, oldest first. @return list<array{role: string, content: string}> */
    private function history(ChatSession $session): array
    {
        $left = (int) config('dashboard.ai.chat_history_chars');
        $messages = [];

        foreach ($session->messages()->reorder('id', 'desc')->where('status', '!=', 'failed')->limit(60)->cursor() as $message) {
            $left -= mb_strlen($message->content);
            if ($left < 0 && $messages !== []) {
                break;
            }
            array_unshift($messages, ['role' => $message->role, 'content' => $message->content]);
        }

        return $messages;
    }

    /** @param array<string, mixed> $data */
    private function emit(string $event, array $data): void
    {
        echo "event: {$event}\ndata: ".json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE)."\n\n";
        if (! app()->runningUnitTests()) {
            if (ob_get_level() > 0) {
                ob_flush();
            }
            flush();
        }
    }

    /** @return array<string, mixed> */
    private function rules(): array
    {
        return [
            'model' => ['sometimes', 'string', Rule::in(array_keys(config('dashboard.ai.models')))],
            'system' => ['sometimes', 'nullable', 'string', 'max:10000'],
        ];
    }

    private function find(Request $request, int $id): ChatSession
    {
        return $request->user()->chatSessions()->findOrFail($id);
    }

    /** @return array<string, mixed> */
    private function present(ChatSession $chat): array
    {
        return [
            'id' => $chat->id,
            'title' => $chat->title,
            'model' => $chat->model,
            'system' => $chat->system,
            'updated_at' => $chat->updated_at->toIso8601String(),
        ];
    }

    /** @return array<string, mixed> */
    private function presentMessage(ChatMessage $m): array
    {
        return [
            'id' => $m->id,
            'role' => $m->role,
            'content' => $m->content,
            'status' => $m->status,
            'error' => $m->error,
            'provider' => $m->provider,
            'tokens' => $m->input_tokens === null ? null : $m->input_tokens + $m->output_tokens,
            'created_at' => $m->created_at->toIso8601String(),
        ];
    }
}

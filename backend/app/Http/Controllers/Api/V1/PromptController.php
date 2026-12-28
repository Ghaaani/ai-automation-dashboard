<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\PromptRequest;
use App\Http\Resources\PromptResource;
use App\Models\Prompt;
use App\Models\PromptVersion;
use App\Models\User;
use App\Support\ApiProblem;
use App\Support\Like;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;

class PromptController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $filter = $request->validate([
            'q' => ['nullable', 'string', 'max:100'],
            'category' => ['nullable', 'integer'],
            'tag' => ['nullable', 'string', 'max:40'],
            'favorite' => ['nullable', 'boolean'],
            'published' => ['nullable', 'boolean'],
        ]);

        $prompts = $request->user()->prompts()
            ->with(['category', 'tags'])
            ->when($filter['q'] ?? null, fn ($query, $q) => $query->where(fn ($w) => $w
                ->whereRaw(...Like::contains('title', $q))
                ->orWhereRaw(...Like::contains('description', $q))
                ->orWhereRaw(...Like::contains('draft_body', $q))))
            ->when($filter['category'] ?? null, fn ($query, $id) => $query->where('category_id', $id))
            ->when($filter['tag'] ?? null, fn ($query, $tag) => $query->whereHas('tags', fn ($t) => $t->where('name', $tag)))
            ->when($request->boolean('favorite'), fn ($query) => $query->where('is_favorite', true))
            ->when($request->boolean('published'), fn ($query) => $query->where('latest_version', '>', 0))
            ->orderByDesc('is_favorite')->orderByDesc('updated_at')->orderByDesc('id')
            ->paginate(24);

        return PromptResource::collection($prompts);
    }

    /** Categories and tags with their numbers, for the filters. */
    public function facets(Request $request): JsonResponse
    {
        $user = $request->user();

        return response()->json(['data' => [
            'categories' => $user->categories()->withCount('prompts')->orderBy('name')->get(['id', 'name']),
            'tags' => $user->tags()->withCount('prompts')->orderBy('name')->get(['id', 'name']),
        ]]);
    }

    public function store(PromptRequest $request): JsonResponse
    {
        $prompt = DB::transaction(fn () => $this->fill(new Prompt, $request));

        return (new PromptResource($prompt->load(['category', 'tags'])))->response()->setStatusCode(201);
    }

    public function show(Request $request, int $prompt): PromptResource
    {
        return new PromptResource($this->find($request, $prompt)->load(['category', 'tags', 'versions']));
    }

    public function update(PromptRequest $request, int $prompt): PromptResource
    {
        $model = $this->find($request, $prompt);
        DB::transaction(fn () => $this->fill($model, $request));

        return new PromptResource($model->refresh()->load(['category', 'tags', 'versions']));
    }

    public function destroy(Request $request, int $prompt): Response
    {
        DB::transaction(function () use ($request, $prompt) {
            $this->find($request, $prompt)->delete();
            $this->dropUnusedTags($request->user());
        });

        return response()->noContent();
    }

    /** Freezes the draft as the next version. */
    public function publish(Request $request, int $prompt): JsonResponse
    {
        $data = $request->validate(['note' => ['nullable', 'string', 'max:200']]);

        return $this->addVersion($request, $prompt, function (Prompt $model) use ($data) {
            $latest = $model->latest();

            if (trim($model->draft_body) === '') {
                throw new ApiProblem('Write the prompt before you publish it.', 422, 'empty_prompt');
            }
            if ($latest !== null && $latest->body === $model->draft_body && $latest->system === $model->draft_system) {
                throw new ApiProblem("The draft is the same as version {$latest->number}.", 409, 'nothing_changed');
            }

            return ['system' => $model->draft_system, 'body' => $model->draft_body, 'note' => $data['note'] ?? ''];
        });
    }

    /** Goes back to an old version. It becomes a new version, so nothing in the history is lost. */
    public function restore(Request $request, int $prompt, int $number): JsonResponse
    {
        return $this->addVersion($request, $prompt, function (Prompt $model) use ($number) {
            $old = $model->versions()->where('number', $number)->firstOrFail();

            if ($number === $model->latest_version) {
                throw new ApiProblem("Version {$number} is already the newest.", 409, 'nothing_changed');
            }

            return ['system' => $old->system, 'body' => $old->body, 'note' => '', 'restored_from' => $number];
        });
    }

    /** @param  callable(Prompt): array<string, mixed>  $content */
    private function addVersion(Request $request, int $id, callable $content): JsonResponse
    {
        $prompt = DB::transaction(function () use ($request, $id, $content) {
            $prompt = $request->user()->prompts()->lockForUpdate()->findOrFail($id);
            $version = $content($prompt);
            $number = $prompt->latest_version + 1;

            $prompt->versions()->save(new PromptVersion([...$version, 'number' => $number, 'created_at' => now()]));
            $prompt->forceFill(['latest_version' => $number, 'draft_system' => $version['system'], 'draft_body' => $version['body']])->save();

            return $prompt;
        });

        return (new PromptResource($prompt->load(['category', 'tags', 'versions'])))->response()->setStatusCode(201);
    }

    private function find(Request $request, int $id): Prompt
    {
        return $request->user()->prompts()->findOrFail($id);
    }

    private function fill(Prompt $prompt, PromptRequest $request): Prompt
    {
        $user = $request->user();
        $data = $request->validated();

        $prompt->fill(collect($data)->only(['title', 'description', 'is_favorite', 'draft_system', 'draft_body'])->all());

        if (array_key_exists('category', $data)) {
            $name = trim((string) $data['category']);
            $prompt->category_id = $name === '' ? null : $user->categories()->firstOrCreate(['name' => $name])->id;
        }

        $user->prompts()->save($prompt);

        if (array_key_exists('tags', $data)) {
            $names = collect($data['tags'])->map(fn ($t) => mb_strtolower(trim($t)))->filter()->unique();
            $prompt->tags()->sync($names->map(fn ($name) => $user->tags()->firstOrCreate(['name' => $name])->id));
            $this->dropUnusedTags($user);
        }

        return $prompt;
    }

    private function dropUnusedTags(User $user): void
    {
        $user->tags()->whereDoesntHave('prompts')->delete();
        $user->categories()->whereDoesntHave('prompts')->delete();
    }
}

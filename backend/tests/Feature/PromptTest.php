<?php

namespace Tests\Feature;

use App\Models\PromptVersion;
use LogicException;
use Tests\TestCase;

class PromptTest extends TestCase
{
    private function make(array $data = []): int
    {
        return $this->postJson('/api/v1/prompts', ['title' => 'Reply', 'draft_body' => 'Answer {{message}}', ...$data])->assertCreated()->json('data.id');
    }

    public function test_search_and_filters_work_together(): void
    {
        $this->signIn();
        $this->make(['title' => 'Friendly reply', 'category' => 'Support', 'tags' => ['Email', ' email ', 'short'], 'is_favorite' => true]);
        $this->make(['title' => 'Summary', 'draft_body' => 'Give 100% of the facts', 'tags' => ['short']]);

        $titles = fn (string $query) => $this->getJson("/api/v1/prompts?{$query}")->assertOk()->json('data.*.title');

        $this->assertSame(['Friendly reply', 'Summary'], $titles(''));
        $this->assertSame(['Friendly reply'], $titles('q=FRIEND'));
        $this->assertSame(['Summary'], $titles('q='.urlencode('100%')));
        $this->assertSame([], $titles('q='.urlencode('_')));
        $this->assertSame(['Friendly reply', 'Summary'], $titles('tag=short'));
        $this->assertSame(['Friendly reply'], $titles('tag=short&favorite=1'));

        $facets = $this->getJson('/api/v1/prompts/facets')->json('data');
        $this->assertSame([['Support', 1]], array_map(fn ($c) => [$c['name'], $c['prompts_count']], $facets['categories']));
        $this->assertSame([['email', 1], ['short', 2]], array_map(fn ($t) => [$t['name'], $t['prompts_count']], $facets['tags']));
        $this->assertSame(['Friendly reply'], $titles('category='.$facets['categories'][0]['id']));
    }

    public function test_tags_that_nobody_uses_disappear(): void
    {
        $this->signIn();
        $id = $this->make(['category' => 'Support', 'tags' => ['email']]);

        $this->patchJson("/api/v1/prompts/{$id}", ['tags' => [], 'category' => null])->assertOk()->assertJsonPath('data.category', null);
        $this->getJson('/api/v1/prompts/facets')->assertExactJson(['data' => ['categories' => [], 'tags' => []]]);
    }

    public function test_publishing_freezes_the_draft(): void
    {
        $this->signIn();
        $id = $this->make();

        $this->postJson("/api/v1/prompts/{$id}/versions", ['note' => 'First'])->assertCreated()
            ->assertJsonPath('data.latest_version', 1)->assertJsonPath('data.versions.0.places', ['message']);
        $this->postJson("/api/v1/prompts/{$id}/versions")->assertConflict()->assertJsonPath('code', 'nothing_changed');

        $this->patchJson("/api/v1/prompts/{$id}", ['draft_body' => 'New text'])->assertOk()->assertJsonPath('data.versions.0.body', 'Answer {{message}}');
        $this->postJson("/api/v1/prompts/{$id}/versions")->assertCreated()->assertJsonPath('data.latest_version', 2);
    }

    public function test_going_back_adds_a_version_and_keeps_the_history(): void
    {
        $this->signIn();
        $id = $this->make();
        $this->postJson("/api/v1/prompts/{$id}/versions");
        $this->patchJson("/api/v1/prompts/{$id}", ['draft_body' => 'Worse']);
        $this->postJson("/api/v1/prompts/{$id}/versions");

        $prompt = $this->postJson("/api/v1/prompts/{$id}/versions/1/restore")->assertCreated()->json('data');

        $this->assertSame([[3, 'Answer {{message}}', 1], [2, 'Worse', null], [1, 'Answer {{message}}', null]],
            array_map(fn ($v) => [$v['number'], $v['body'], $v['restored_from']], $prompt['versions']));
        $this->assertSame('Answer {{message}}', $prompt['draft_body']);
        $this->postJson("/api/v1/prompts/{$id}/versions/3/restore")->assertConflict();
        $this->postJson("/api/v1/prompts/{$id}/versions/9/restore")->assertNotFound();
    }

    public function test_a_version_cannot_be_changed_in_code_either(): void
    {
        $this->signIn();
        $id = $this->make();
        $this->postJson("/api/v1/prompts/{$id}/versions");

        $this->expectException(LogicException::class);
        PromptVersion::query()->first()->update(['body' => 'changed']);
    }

    public function test_a_workflow_keeps_using_the_version_it_was_given(): void
    {
        $user = $this->signIn();
        $id = $this->make(['draft_body' => 'First {{message}}']);
        $this->postJson("/api/v1/prompts/{$id}/versions");
        $this->patchJson("/api/v1/prompts/{$id}", ['draft_body' => 'Second {{message}}']);
        $this->postJson("/api/v1/prompts/{$id}/versions");

        $variables = [['name' => 'message', 'value' => '{{start.message}}']];
        $asked = fn (array $config) => $this->runNow($this->workflow($user, self::oneStep('ai', ['prompt_id' => $id, 'variables' => $variables, ...$config])), ['message' => 'Hi'])
            ->steps->firstWhere('node_id', 'step')->input['prompt'];

        $this->assertSame('First Hi', $asked(['prompt_version' => 1]));
        $this->assertSame('Second Hi', $asked(['prompt_version' => null]));
    }

    public function test_an_empty_prompt_cannot_be_published(): void
    {
        $this->signIn();
        $id = $this->make(['draft_body' => '']);

        $this->postJson("/api/v1/prompts/{$id}/versions")->assertUnprocessable()->assertJsonPath('code', 'empty_prompt');
    }
}

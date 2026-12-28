<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('categories', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('name', 60);
            $table->timestamps();
            $table->unique(['user_id', 'name']);
        });

        Schema::create('tags', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('name', 40);
            $table->unique(['user_id', 'name']);
        });

        Schema::create('prompts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('category_id')->nullable()->constrained()->nullOnDelete();
            $table->string('title', 120);
            $table->string('description', 300)->default('');
            $table->boolean('is_favorite')->default(false);
            // The draft is the only editable copy. Publishing freezes it into prompt_versions.
            $table->text('draft_system');
            $table->text('draft_body');
            $table->unsignedInteger('latest_version')->default(0);
            $table->timestamps();
            $table->index(['user_id', 'updated_at']);
            $table->index(['user_id', 'is_favorite']);
        });

        Schema::create('prompt_tag', function (Blueprint $table) {
            $table->foreignId('prompt_id')->constrained()->cascadeOnDelete();
            $table->foreignId('tag_id')->constrained()->cascadeOnDelete();
            $table->primary(['prompt_id', 'tag_id']);
        });

        Schema::create('prompt_versions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('prompt_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('number');
            $table->text('system');
            $table->text('body');
            $table->string('note', 200)->default('');
            $table->unsignedInteger('restored_from')->nullable();
            $table->timestamp('created_at')->useCurrent();
            $table->unique(['prompt_id', 'number']);
        });
    }

    public function down(): void
    {
        foreach (['prompt_versions', 'prompt_tag', 'prompts', 'tags', 'categories'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};

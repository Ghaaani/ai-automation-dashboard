<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('workflows', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('name', 120);
            $table->string('description', 300)->default('');
            // Steps and lines are always read and written together, so they are one document.
            $table->json('graph');
            // Goes up by one on every save. A save that quotes an old revision is refused.
            $table->unsignedInteger('revision')->default(1);
            $table->timestamps();
            $table->index(['user_id', 'updated_at']);
        });

        Schema::create('workflow_hooks', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workflow_id')->unique()->constrained()->cascadeOnDelete();
            $table->uuid('public_id')->unique();
            $table->text('secret');
            $table->boolean('enabled')->default(true);
            $table->timestamp('last_used_at')->nullable();
            $table->timestamps();
        });

        Schema::create('connections', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('kind', 20)->default('n8n');
            $table->string('name', 80);
            $table->text('url');
            $table->text('secret');
            $table->timestamp('last_ok_at')->nullable();
            $table->timestamps();
            $table->unique(['user_id', 'name']);
        });

        Schema::create('runs', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('workflow_id')->constrained()->cascadeOnDelete();
            $table->ulid('retry_of')->nullable();
            $table->string('trigger', 12);
            $table->string('status', 12);
            $table->unsignedInteger('revision');
            // The exact graph this run executes. Editing the workflow never changes a run.
            $table->json('graph');
            $table->json('input');
            $table->json('output')->nullable();
            $table->string('error', 500)->nullable();
            $table->string('error_node', 40)->nullable();
            $table->string('idempotency_key', 100)->nullable();
            $table->unsignedInteger('event_seq')->default(0);
            $table->timestamp('deadline_at')->nullable();
            $table->timestamp('started_at', 3)->nullable();
            $table->timestamp('finished_at', 3)->nullable();
            $table->unsignedInteger('duration_ms')->nullable();
            $table->timestamps();
            $table->unique(['user_id', 'idempotency_key']);
            $table->index(['user_id', 'created_at']);
            $table->index(['user_id', 'status']);
            $table->index(['workflow_id', 'created_at']);
            $table->index(['status', 'deadline_at']);
        });

        Schema::create('run_steps', function (Blueprint $table) {
            $table->id();
            $table->foreignUlid('run_id')->constrained()->cascadeOnDelete();
            $table->string('node_id', 40);
            $table->unsignedSmallInteger('position');
            $table->string('type', 20);
            $table->string('label', 80);
            $table->string('status', 12)->default('pending');
            $table->unsignedSmallInteger('attempt')->default(0);
            $table->boolean('reused')->default(false);
            $table->json('input')->nullable();
            $table->json('output')->nullable();
            $table->string('error', 500)->nullable();
            $table->timestamp('available_at', 3)->nullable();
            $table->timestamp('started_at', 3)->nullable();
            $table->timestamp('finished_at', 3)->nullable();
            $table->unsignedInteger('duration_ms')->nullable();
            $table->unique(['run_id', 'node_id']);
            $table->index(['status', 'started_at']);
        });

        Schema::create('run_events', function (Blueprint $table) {
            $table->id();
            $table->foreignUlid('run_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('seq');
            $table->string('level', 8);
            $table->string('node_id', 40)->nullable();
            $table->string('message', 500);
            $table->timestamp('created_at', 3);
            $table->unique(['run_id', 'seq']);
        });

        // One row per accepted delivery, so the same webhook sent twice starts one run.
        Schema::create('hook_deliveries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workflow_hook_id')->constrained()->cascadeOnDelete();
            $table->string('delivery_id', 100);
            $table->foreignUlid('run_id')->nullable()->constrained()->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();
            $table->unique(['workflow_hook_id', 'delivery_id']);
            $table->index('created_at');
        });
    }

    public function down(): void
    {
        foreach (['hook_deliveries', 'run_events', 'run_steps', 'runs', 'connections', 'workflow_hooks', 'workflows'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};

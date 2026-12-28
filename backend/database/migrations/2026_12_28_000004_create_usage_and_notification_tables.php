<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ai_keys', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained()->cascadeOnDelete();
            $table->text('secret');
            $table->string('last_four', 4);
            $table->timestamp('checked_at')->nullable();
            $table->timestamps();
        });

        Schema::create('usage_records', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUlid('run_id')->nullable()->constrained()->nullOnDelete();
            $table->string('source', 12);
            $table->string('provider', 20);
            $table->string('model', 60);
            $table->unsignedInteger('input_tokens');
            $table->unsignedInteger('output_tokens');
            // Millionths of a US dollar. Null when the price of the model is not known.
            $table->unsignedBigInteger('cost_micros')->nullable();
            $table->unsignedInteger('duration_ms')->default(0);
            $table->timestamp('created_at')->useCurrent();
            $table->index(['user_id', 'created_at']);
        });

        Schema::create('notifications', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUlid('run_id')->nullable()->constrained()->nullOnDelete();
            $table->string('type', 30);
            $table->string('title', 160);
            $table->string('body', 500)->default('');
            // Stops the same alert from being raised twice, for example the daily usage alert.
            $table->string('dedupe_key', 100)->nullable();
            $table->timestamp('read_at')->nullable();
            $table->timestamp('created_at')->useCurrent();
            $table->unique(['user_id', 'dedupe_key']);
            $table->index(['user_id', 'read_at']);
        });
    }

    public function down(): void
    {
        foreach (['notifications', 'usage_records', 'ai_keys'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};

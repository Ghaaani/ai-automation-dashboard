<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class UsageRecord extends Model
{
    public $timestamps = false;

    protected $fillable = ['run_id', 'source', 'provider', 'model', 'input_tokens', 'output_tokens', 'cost_micros', 'duration_ms', 'created_at'];

    protected function casts(): array
    {
        return ['created_at' => 'datetime', 'input_tokens' => 'integer', 'output_tokens' => 'integer', 'cost_micros' => 'integer'];
    }
}

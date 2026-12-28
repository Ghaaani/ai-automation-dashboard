<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class ChatMessage extends Model
{
    protected $fillable = ['role', 'content', 'status', 'error', 'provider', 'input_tokens', 'output_tokens'];

    protected $attributes = ['status' => 'complete'];
}

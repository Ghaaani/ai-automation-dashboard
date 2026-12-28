<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class HookDelivery extends Model
{
    public $timestamps = false;

    protected $fillable = ['workflow_hook_id', 'delivery_id', 'run_id', 'created_at'];
}

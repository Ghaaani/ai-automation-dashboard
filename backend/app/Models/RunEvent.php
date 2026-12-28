<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class RunEvent extends Model
{
    public $timestamps = false;

    protected $dateFormat = 'Y-m-d H:i:s.v';

    protected $guarded = [];

    protected function casts(): array
    {
        return ['created_at' => 'datetime', 'seq' => 'integer'];
    }
}

<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Connection extends Model
{
    protected $fillable = ['kind', 'name', 'url', 'secret', 'last_ok_at'];

    protected $hidden = ['url', 'secret'];

    protected function casts(): array
    {
        return ['url' => 'encrypted', 'secret' => 'encrypted', 'last_ok_at' => 'datetime'];
    }
}

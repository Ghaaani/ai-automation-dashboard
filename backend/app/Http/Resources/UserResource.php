<?php

namespace App\Http\Resources;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin User */
class UserResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'email' => $this->email,
            'settings' => [
                'daily_token_limit' => $this->setting('daily_token_limit'),
                'default_model' => $this->setting('default_model'),
                'notify_on_success' => $this->setting('notify_on_success'),
            ],
        ];
    }
}

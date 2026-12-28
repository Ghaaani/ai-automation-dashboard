<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class PromptRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true; // the controller only looks at the signed-in user's own prompts
    }

    protected function prepareForValidation(): void
    {
        // Empty text arrives as null. For these fields, empty is a real value.
        foreach (['description', 'draft_system', 'draft_body'] as $key) {
            if ($this->exists($key) && $this->input($key) === null) {
                $this->merge([$key => '']);
            }
        }
    }

    public function rules(): array
    {
        $title = $this->isMethod('POST') ? 'required' : 'sometimes';

        return [
            'title' => [$title, 'required', 'string', 'max:120'],
            'description' => ['sometimes', 'string', 'max:300'],
            'category' => ['sometimes', 'nullable', 'string', 'max:60'],
            'tags' => ['sometimes', 'array', 'max:12'],
            'tags.*' => ['string', 'max:40'],
            'is_favorite' => ['sometimes', 'boolean'],
            'draft_system' => ['sometimes', 'string', 'max:10000'],
            'draft_body' => ['sometimes', 'string', 'max:20000'],
        ];
    }
}

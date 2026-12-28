<?php

namespace App\Http\Requests;

use App\Workflows\NodeType;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Checks the form of a workflow, not its sense. A half-drawn workflow can be saved;
 * GraphValidator decides whether it may run.
 */
class WorkflowRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true; // the controller only looks at the signed-in user's own workflows
    }

    protected function prepareForValidation(): void
    {
        if ($this->exists('description') && $this->input('description') === null) {
            $this->merge(['description' => '']);
        }
    }

    public function rules(): array
    {
        $new = $this->isMethod('POST');

        return [
            'name' => [$new ? 'required' : 'sometimes', 'required', 'string', 'max:120'],
            'description' => ['sometimes', 'string', 'max:300'],
            'revision' => [$new ? 'prohibited' : 'required', 'integer', 'min:1'],
            'graph' => ['sometimes', 'array:nodes,edges'],
            'graph.nodes' => ['required_with:graph', 'array', 'max:'.config('dashboard.runs.max_nodes')],
            'graph.nodes.*' => ['array:id,type,label,position,config'],
            'graph.nodes.*.id' => ['required', 'string', 'regex:/^[a-z][a-z0-9_]{0,39}$/', 'distinct'],
            'graph.nodes.*.type' => ['required', Rule::enum(NodeType::class)],
            'graph.nodes.*.label' => ['nullable', 'string', 'max:80'],
            'graph.nodes.*.position' => ['required', 'array:x,y'],
            'graph.nodes.*.position.x' => ['required', 'numeric', 'between:-100000,100000'],
            'graph.nodes.*.position.y' => ['required', 'numeric', 'between:-100000,100000'],
            'graph.nodes.*.config' => ['present', 'array'],
            'graph.nodes.*.config.fields' => ['sometimes', 'array', 'max:20'],
            'graph.nodes.*.config.fields.*' => ['array'],
            'graph.nodes.*.config.fields.*.name' => ['nullable', 'string', 'max:80'],
            'graph.nodes.*.config.fields.*.options' => ['sometimes', 'array', 'max:20'],
            'graph.nodes.*.config.fields.*.options.*' => ['nullable', 'string', 'max:80'],
            'graph.nodes.*.config.headers' => ['sometimes', 'array', 'max:20'],
            'graph.nodes.*.config.headers.*' => ['array'],
            'graph.nodes.*.config.headers.*.name' => ['nullable', 'string', 'max:80'],
            'graph.nodes.*.config.variables' => ['sometimes', 'array', 'max:20'],
            'graph.nodes.*.config.variables.*' => ['array'],
            'graph.nodes.*.config.variables.*.name' => ['nullable', 'string', 'max:80'],
            'graph.edges' => ['present_with:graph', 'array', 'max:'.config('dashboard.runs.max_edges')],
            'graph.edges.*' => ['array:id,source,target,branch'],
            'graph.edges.*.id' => ['required', 'string', 'max:120'],
            'graph.edges.*.source' => ['required', 'string', 'max:40'],
            'graph.edges.*.target' => ['required', 'string', 'max:40'],
            'graph.edges.*.branch' => ['nullable', Rule::in(['yes', 'no'])],
        ];
    }

    /** Rules cannot say this well: every other setting of a step is a plain value, not a nested list. */
    public function after(): array
    {
        return [function ($validator) {
            foreach ((array) $this->input('graph.nodes', []) as $i => $node) {
                foreach ((array) ($node['config'] ?? []) as $key => $value) {
                    $isList = in_array($key, ['fields', 'headers', 'variables'], true);
                    if (! $isList && is_array($value)) {
                        $validator->errors()->add("graph.nodes.{$i}.config.{$key}", 'This setting has the wrong form.');
                    }
                    foreach ($isList && is_array($value) ? $value : [] as $row) {
                        foreach (is_array($row) ? $row : [] as $name => $cell) {
                            if ($name !== 'options' && is_array($cell)) {
                                $validator->errors()->add("graph.nodes.{$i}.config.{$key}", 'This setting has the wrong form.');
                            }
                        }
                    }
                }
            }
        }];
    }
}

<?php

namespace App\Workflows;

use App\Models\Run;
use App\Models\RunStep;
use App\Models\User;

/** Everything a step may see while it runs. */
final class StepContext
{
    /**
     * @param  array<string, mixed>  $config
     * @param  array<string, mixed>  $values  outputs of the earlier steps, by step id
     */
    public function __construct(
        public readonly Run $run,
        public readonly RunStep $step,
        public readonly User $user,
        public readonly array $config,
        public readonly Template $template,
        public readonly array $values,
    ) {}

    public function text(string $key): string
    {
        return $this->template->text((string) ($this->config[$key] ?? ''));
    }

    /** Fills in a list of {name, value} rows. @return array<string, mixed> */
    public function rows(string $key): array
    {
        $rows = [];
        foreach ($this->config[$key] ?? [] as $row) {
            if (trim((string) ($row['name'] ?? '')) !== '') {
                $rows[(string) $row['name']] = $this->template->value((string) ($row['value'] ?? ''));
            }
        }

        return $rows;
    }
}

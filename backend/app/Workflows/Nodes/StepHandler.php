<?php

namespace App\Workflows\Nodes;

use App\Workflows\StepContext;
use App\Workflows\StepFailure;
use App\Workflows\StepResult;

interface StepHandler
{
    /** @throws StepFailure */
    public function run(StepContext $context): StepResult;
}

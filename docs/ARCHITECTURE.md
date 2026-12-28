# How it is built

```mermaid
flowchart LR
  B[Screens<br>React] -- REST, token --> A[API<br>Laravel]
  P[n8n or any program] -- signed webhook --> A
  A -- one job per step --> Q[(MySQL<br>data and queue)]
  Q --> W[Queue workers]
  W --> AI{AI gateway}
  AI --> O[OpenAI]
  AI --> D[Demo answers]
  W -- signed --> N[n8n]
  W -- guarded --> H[Web addresses]
```

## Folders

| Folder | What is in it |
|---|---|
| `backend/app/Workflows` | The engine: `Graph`, `GraphValidator`, `Template`, `RunStarter`, `RunEngine` and one class per kind of step in `Nodes` |
| `backend/app/Ai` | `AiGateway` chooses who answers, counts tokens and keeps the daily limit |
| `backend/app/Outbound` | The guard every outgoing call passes |
| `frontend/src/workflow` | The same rules in TypeScript, plus the shape of the tracks |
| `frontend/src/features` | One folder per page |
| `frontend/src/demo` | The stand-in server of the demo build. It is not part of the real build |
| `contract` | Examples and test cases that both sides read |

## What happens in a run

1. `RunStarter` checks the workflow and the input, and saves the run with a copy of the workflow and one row per step. An `Idempotency-Key` makes a repeated request return the same run.
2. `RunEngine::advance()` locks the run, looks at the finished steps and puts the ones that may start into the queue. A step starts when all lines into it are settled and at least one is live. If none is live, it is skipped.
3. A worker calls `RunEngine::execute()`. It claims the step with one update, so a job that is delivered twice does nothing the second time. Then it does the work, saves the answer and calls `advance()` again.
4. A wait or a new try puts the job back with a delay. No worker sleeps.
5. When every step is settled, the run ends and a notification is written.

**A run is stopped:** open steps are marked at once. If a call was already on its way, its answer is thrown away when it comes.

**A worker dies:** `runs:sweep` runs every minute and ends steps that have been silent for too long. Opening the run does the same check.

## Data

```mermaid
erDiagram
  users ||--o{ prompts : has
  prompts ||--o{ prompt_versions : "never change"
  users ||--o{ workflows : has
  workflows ||--o| workflow_hooks : "may have"
  workflows ||--o{ runs : has
  runs ||--o{ run_steps : "one per step"
  runs ||--o{ run_events : "the log"
  users ||--o{ chat_sessions : has
  users ||--o{ usage_records : "tokens and cost"
  users ||--o{ connections : "n8n addresses, encrypted"
  users ||--o| ai_keys : "encrypted"
```

Every query starts from the signed-in user, for example `$user->runs()->findOrFail($id)`. A test asks for every kind of record with a second account and expects "not found".

## Adding a kind of step

1. A class in `backend/app/Workflows/Nodes`, and its line in `NodeType`.
2. Its rules in `GraphValidator` and in `frontend/src/workflow/validate.ts`, with cases in `contract/build.mjs`.
3. Its name and icon in `frontend/src/workflow/steps.ts`, and its form in `Inspector.tsx`.

# AI Automation Dashboard

Draw a workflow from AI steps, questions and web calls. Run it, watch every step light up, read its log, and go on from the step that failed.

It is a small tool in the spirit of n8n, built to show how such a tool works inside: a visual editor, a workflow engine on a real queue, signed webhooks, prompt versions and cost tracking.

**[Try the demo](https://ghaaani.github.io/ai-automation-dashboard/)**, with sample data and no account.

**It works without any key or paid service.** Until an OpenAI key is added, a labelled stand-in gives demo answers through the same code path.

## What it is for, and for whom

It is for repeated text work: read a message, decide what it is about, answer it or pass it on.

- **Small shops and support teams** sort customer messages and prepare answers.
- **Freelancers and office workers** repeat an AI task without copying and pasting.
- **People who use n8n** add AI steps to what they already have.

Using it needs no code. Installing it does need the steps further down.

## How to use it

1. Open **Workflows** and press **New workflow**. Choose an example, or start with an empty board.
2. Add steps, connect them, and fill in each one. The board tells you what is missing.
3. Press **Run** and watch each step light up. If one fails, fix the cause and press **Go on from here**.
4. Keep good questions in **Prompts**, and look at tokens and cost in **Usage**.
5. For real AI answers, add an OpenAI key in **Settings**. OpenAI charges for its use.

## What it does

- **Workflow builder:** drag steps onto a board, connect them, and see what is missing before you run. Undo, tidy up, keyboard and phone work too.
- **Nine kinds of steps:** start, ask AI, yes or no, call a web address, send to n8n, write text, wait, notify me, result.
- **Live runs:** each step is its own queue job. The board and a timeline show it as it happens.
- **When things go wrong:** automatic tries, a time limit, a stop button, and "go on from here", which keeps the steps that worked.
- **History:** search and filter runs, and lay the last 20 over each other to see which step is slow.
- **Prompt library:** categories, tags, favorites, versions that never change, a word by word comparison, and going back.
- **Chat:** try a question with streamed answers before it goes into a workflow.
- **Usage:** tokens, estimated cost, failed runs and the usual run time per day, model and workflow, with a daily limit.
- **Webhooks:** n8n or any program can start a workflow with a signed message, and a workflow can start one in n8n.

## The idea behind the look

A workflow is a track plan, so the screens borrow from a railway signal box: tiles, dark tracks, and lamps that light where the run has been. The run timeline is a "train graph", the chart that railways plan with: steps down the side, time across, one line per run.

## Built with

| Part | Used here |
|---|---|
| **Languages** | PHP 8.3, TypeScript, JavaScript, SQL, HTML, CSS, a little shell script |
| **Back end** | Laravel 13, Eloquent, Laravel Sanctum, database queues, task scheduler, REST API |
| **Database** | MySQL 8, with SQLite as the easy choice for a first look |
| **Front end** | React 19, Vite 8, Tailwind CSS 4, React Router 8, TanStack Query 5, React Flow 13 |
| **AI** | OpenAI Responses API with streaming and strict JSON fields |
| **Automation** | n8n over webhooks in both directions, signed with HMAC SHA-256 |
| **Tests** | PHPUnit, Vitest, Testing Library, Laravel Pint, oxlint, GitHub Actions |

**Skills it shows:** REST API design, database modelling, queues and concurrency, workflow engine design, API security, prompt versioning, LLM integration and cost control, webhooks, accessible interface design, responsive layout, data visualization, automated testing.

## Run it on your computer (Windows, macOS or Linux)

You need [PHP 8.3 or newer](https://www.php.net/downloads), [Composer](https://getcomposer.org/download/), [Node.js 20.19 or newer](https://nodejs.org) and, if you like, MySQL 8.

On Windows, PHP from XAMPP, Laragon or Herd is fine. In `php.ini`, these extensions must be on: `curl`, `mbstring`, `openssl`, `pdo_mysql`, and `pdo_sqlite` for the short way.

**The short way, with nothing else to install:**

```
npm run setup -- --sqlite --sample
npm run dev
```

Open http://localhost:5173 and sign in with the sample account. The first command prints its password.

**With MySQL:**

1. Create an empty database named `ai_dashboard`.
2. Copy `backend/.env.example` to `backend/.env` and fill in `DB_USERNAME` and `DB_PASSWORD`.
3. Run `npm run setup`, then `npm run dev`, and make your account on the login page.

`npm run dev` starts the API, two queue workers, the scheduler and the screens together. Ctrl+C stops them.

**Only the demo, without PHP:**

```
cd frontend
npm install
npm run build:demo
npm run preview -- --outDir dist-demo
```

## Tests

```
npm test                 all tests, code style and the build
node scripts/e2e.mjs     a real server with four workers, used from the outside
```

Results on 28 December 2026, PHP 8.3.6:

| What | Result |
|---|---|
| API tests on SQLite and on MySQL 8.0 | 145 of 145 pass on each |
| Screen and logic tests | 78 of 78 pass |
| Whole system on SQLite and on MySQL: parallel branches, 20 equal starts at once, stop, retry, signed webhooks, blocked private addresses, streaming, the real screens on the real API | 14 of 14 pass on each |

**What was only tested with stand-ins:** OpenAI and n8n. Small local servers played their part, so the requests, signatures and streaming are checked, but no call to the real OpenAI and no real n8n has been made yet. The demo is online. The whole app with its server is not yet.

## What is not in it

No password reset by email, no start by schedule, and no "for each item" step. [ROADMAP.md](ROADMAP.md) has the full list and why.

## More

- [How it is built](docs/ARCHITECTURE.md), [the API](docs/API.md), [security](docs/SECURITY.md)
- [Going online](docs/DEPLOYMENT.md), [running it](docs/OPERATIONS.md), [using it with n8n](docs/N8N.md)
- [Project status](PROJECT_STATUS.md), [decisions](DECISIONS.md), [changes](CHANGELOG.md)

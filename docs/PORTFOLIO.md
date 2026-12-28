# Portfolio entry

**AI Automation Dashboard**

Draw AI workflows like a track plan, run them, and watch every step as it happens.

**The problem.** Small teams repeat the same text work all day: read a message, decide what it is about, answer it or pass it on. A script can do that until something fails in the middle, and then nobody knows what was already done.

**How it works.** You draw the steps on a board and connect them. Each step runs as its own background job, so branches work side by side and a failed run goes on from the step that broke. AI steps give back named fields that the next step can use. Every run keeps its log, its cost and a timeline. n8n and other programs can start a workflow, or be started by one, with signed messages.

**What I am proud of.** The engine holds up when things happen at once: 20 equal starts make one run, a repeated webhook does nothing twice, and a stopped run stays stopped even when a late answer arrives. The tests check this with a real server and four workers, on MySQL and SQLite.

**Built with.** PHP, TypeScript, JavaScript, SQL, HTML, CSS. Laravel 13, Laravel Sanctum, MySQL, SQLite. React 19, Vite, Tailwind CSS, React Router, TanStack Query, React Flow. OpenAI API, n8n webhooks. PHPUnit, Vitest, Testing Library, GitHub Actions.

**Skills.** REST API design, database modelling, queues and concurrency, workflow engine design, API security, LLM integration, prompt versioning, webhooks, accessible interface design, responsive layout, data visualization, automated testing.

**To say plainly:** AI answers in the demo are stand-ins, and OpenAI and n8n have so far been tested with stand-in servers.

## Short version, for a card

A workflow tool for AI tasks, like a small n8n. Draw it, run it, watch every step light up, and go on from the one that failed. Laravel, React, MySQL, OpenAI, n8n.

## GitHub topics

`laravel` `react` `typescript` `php` `mysql` `tailwindcss` `vite` `openai` `n8n` `workflow-automation` `react-flow` `rest-api`

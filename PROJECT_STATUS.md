# Project status

28 December 2026, version 1.0.0

| Module | State | Checked by |
|---|---|---|
| Login and dashboard | Done | API tests, screen tests, whole system |
| Prompt library | Done | API tests, screen tests |
| Prompt versions | Done | API tests, screen tests |
| Chat playground | Done | API tests, screen tests, streaming in the whole system |
| Workflow builder | Done | 50 cases shared by PHP and TypeScript, screen tests |
| Workflow execution | Done | API tests, whole system with 4 workers |
| Execution history | Done | API tests, screen tests |
| Usage analytics | Done | API tests, screen tests |
| OpenAI | Written | Stand-in server only. No paid call was made |
| n8n | Written | Stand-in server only. No real n8n was used |
| Notifications | Done, inside the app | API tests, screen tests |
| Deployment | Written down, not done | Start scripts were run locally in production mode |

## Not checked yet

- The pages were tested in a simulated browser and looked at through a print tool. Nobody has gone through them in Chrome, Safari or Firefox yet.
- Setup was run on Linux. The scripts are written for Windows too, but were not run there.
- Screen readers were not tried by hand.

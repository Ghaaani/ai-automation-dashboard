# Running it

## What must be running

| Part | Command | If it stops |
|---|---|---|
| API | web server on `backend/public` | Nothing works |
| Queue worker, one or more | `php artisan queue:work --timeout=150` | Runs stay on "Queued". The run page says so after 8 seconds |
| Scheduler | `php artisan schedule:work`, or `schedule:run` every minute | Stuck runs end only when somebody opens them |

More workers mean more steps at the same time. Restart them after every update with `php artisan queue:restart`.

## Checks

- `GET /up` answers 200 when the API runs.
- `php artisan queue:failed` lists jobs that broke. A failed workflow step is not one of them: it is part of its run.
- `php artisan runs:sweep` ends stuck runs by hand.

## Common problems

| What you see | Why | What to do |
|---|---|---|
| Runs stay on "Queued" | No worker | Start one |
| "The server cannot be reached" | The API is down, or its `FRONTEND_URLS` lacks this site | Start it, or add the address and restart |
| "OpenAI did not accept the API key" | Wrong or removed key | Settings, remove it, add a new one |
| AI steps stop during the day | Daily token limit | Settings, or wait until midnight UTC |
| Saved OpenAI keys cannot be read | `APP_KEY` changed | Put the old one in `APP_PREVIOUS_KEYS`, or enter the keys again |
| "… is on a private network" for n8n on this computer | Private addresses are blocked | `OUTBOUND_ALLOW_PRIVATE=localhost:5678` in `backend/.env`, only while developing |

## Backup

Save the database, and keep `APP_KEY` in another safe place. One without the other cannot bring the encrypted keys back.

## Costs

OpenAI is the only thing that costs money per use. Set a monthly limit in the OpenAI account as well. With `REGISTRATION_OPEN=true` and `OPENAI_API_KEY` set on the server, every new account can spend up to its daily limit, so close one of the two on a public server.

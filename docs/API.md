# The API

Everything is under `/api/v1` and speaks JSON. After signing in, send `Authorization: Bearer <token>`.

Lists answer with `{ "data": [...], "meta": { "current_page", "last_page", "total" } }` and take `?page=`. Single records are in `data`.

Errors look like this. `errors` is there only when single fields are wrong:

```json
{ "message": "A sentence for people.", "code": "a_word_for_programs", "errors": { "email": ["…"] } }
```

| Status | Meaning |
|---|---|
| 401 | Not signed in, or a wrong webhook signature |
| 404 | It does not exist, or it belongs to somebody else |
| 409 | It does not fit the present state, such as a retry of a run that is still going |
| 413 | Too big |
| 422 | Something in the request is wrong |
| 429 | Too fast. `Retry-After` says how long to wait |

## Account

| | | |
|---|---|---|
| POST | `/auth/register` | `name`, `email`, `password` (10 or more characters) |
| POST | `/auth/login` | `email`, `password`, `remember`. Gives `token`, `expires_at`, `user` |
| POST | `/auth/logout` | |
| GET, PATCH, DELETE | `/me` | Name and settings. Deleting needs `password` |
| PUT | `/me/password` | `current_password`, `password` |
| GET | `/meta` | Models, prices and whether registration is open. No sign-in needed |

## Workflows and runs

| | | |
|---|---|---|
| GET, POST | `/workflows` | List with `?q=`, or make one with `name`, `description`, `graph` |
| GET, PATCH, DELETE | `/workflows/{id}` | Send `revision` when saving. If somebody saved in between, the answer is 409 `changed_elsewhere` |
| POST | `/workflows/{id}/duplicate` | |
| GET | `/workflows/{id}/timings` | When each step of the last 20 runs began and ended |
| POST | `/workflows/{id}/runs` | `input`. Send a new `Idempotency-Key` header per wish: the same key gives the same run |
| GET, POST, PATCH, DELETE | `/workflows/{id}/hook` | The webhook. POST gives a new `secret`, shown once |
| GET | `/runs` | Filters: `status`, `workflow`, `trigger`, `from`, `to`, `q` |
| GET | `/runs/{id}` | With steps, log and the workflow as it was |
| POST | `/runs/{id}/cancel` | |
| POST | `/runs/{id}/retry` | `from`: `failed` keeps the steps that worked, `start` does everything again |
| POST | `/hooks/{address}` | For other programs. See [N8N.md](N8N.md) |

A workflow is a `graph`:

```json
{
  "nodes": [{ "id": "sort", "type": "ai", "label": "Read and sort", "position": { "x": 312, "y": 168 }, "config": {} }],
  "edges": [{ "id": "e1", "source": "start", "target": "sort", "branch": null }]
}
```

`branch` is `yes` or `no` for a line out of a condition. `contract/starters.json` has three complete examples.

A run is `queued`, `running`, `succeeded`, `failed`, `cancelled` or `timed_out`. A step can also be `pending`, `waiting` or `skipped`.

## Prompts and chat

| | | |
|---|---|---|
| GET, POST | `/prompts` | Filters: `q`, `category`, `tag`, `favorite`, `published` |
| GET | `/prompts/facets` | Categories and tags |
| GET, PATCH, DELETE | `/prompts/{id}` | PATCH changes the draft, never a version |
| POST | `/prompts/{id}/versions` | Publishes the draft, with a `note` |
| POST | `/prompts/{id}/versions/{number}/restore` | |
| GET, POST | `/chats` | |
| GET, PATCH, DELETE | `/chats/{id}` | |
| POST | `/chats/{id}/messages` | `content`. Answers as an event stream: `message`, many `text`, then `done` or `problem` |

## The rest

| | | |
|---|---|---|
| GET | `/dashboard`, `/usage?days=30` | Days: 7, 30 or 90 |
| GET, PUT, DELETE | `/ai-key` | PUT takes `key`. It is never given back |
| POST | `/ai-key/check` | One tiny question to OpenAI |
| GET, POST | `/connections` | n8n addresses: `name`, `url` |
| PATCH, DELETE | `/connections/{id}` | |
| POST | `/connections/{id}/test` | |
| GET | `/notifications` | |
| POST | `/notifications/read` | |

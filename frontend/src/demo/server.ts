import type { Graph, Notice, Prompt, Run, RunDay, Sums, Workflow } from '@/api/types';
import type { Reply, Send, Transport } from '@/api/client';
import { GRID } from '@/workflow/graph';
import { placesIn } from '@/workflow/template';
import { blocks, validate } from '@/workflow/validate';
import { answer } from './ai';
import { advance, cancel, isDone, log, makeRun, readInput, type LiveRun, type World } from './engine';
import { demoWeb, makeId, makeSeed, recordUse, VERSION, type State } from './seed';

/**
 * A stand-in for the Laravel server that lives in this browser tab, so the product can be tried
 * without a server, an account or a key. It answers the same addresses with the same shapes.
 * It is only part of the demo build and never of the real one.
 */
const STORE = 'ai-automation-dashboard-demo';
const DAY = 86_400_000;
const PRICES_FROM = '2026-12-28';

let state = load();
let saving: ReturnType<typeof setTimeout> | undefined;

function load(): State {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? 'null') as State | null;
    if (saved?.version === VERSION) {
      // Nobody worked on these while the page was closed.
      for (const run of saved.runs) if (!isDone(run.status)) cancel(run, { ...world, finished() {}, changed() {} });
      return saved;
    }
  } catch {
    // Storage can be off or full. The demo then simply starts new.
  }
  return makeSeed();
}

function save() {
  clearTimeout(saving);
  saving = setTimeout(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify({ ...state, runs: state.runs.slice(0, 80) }));
    } catch {
      // see load()
    }
  }, 300);
}

export function resetDemo() {
  state = makeSeed();
  save();
}

const now = () => Date.now();
const iso = (ms = now()) => new Date(ms).toISOString();
const id = () => state.nextId++;

const tried = new Map<string, number>();
const world: World = {
  now,
  pause: (node) => ({ ai: 1500 + Math.random() * 900, http: 1000, n8n: 900, wait: Number(node.config.seconds) * 1000 })[node.type as string] ?? 420,
  later: (action, ms) => void setTimeout(action, ms),
  call: (_method, url) => demoWeb(url),
  // The first try of every run is refused, so that trying again can be seen.
  n8n: () => {
    const run = state.runs[0]!.id;
    tried.set(run, (tried.get(run) ?? 0) + 1);
    return tried.get(run) === 1 ? { name: 'n8n (stand-in)', status: 503, body: null } : { name: 'n8n (stand-in)', status: 200, body: { received: true } };
  },
  prompt: (promptId, version) => {
    const prompt = state.prompts.find((p) => p.id === promptId)!;
    const v = prompt.versions!.find((x) => x.number === (version ?? prompt.latest_version))!;
    return { title: prompt.title, ...v };
  },
  used: (run, model, input, output) => recordUse(state, run as LiveRun, 'run', model, input, output, now()),
  notify: (run, title, body) => note({ type: 'workflow', title, body, run_id: run.id }),
  finished: (run) => {
    if (run.status === 'cancelled' || (run.status === 'succeeded' && !state.user.settings.notify_on_success)) return;
    const failed = run.status !== 'succeeded';
    note({ type: failed ? 'run_failed' : 'run_succeeded', title: `${run.workflow.name} ${failed ? 'failed' : 'finished'}`, body: run.error ?? '', run_id: run.id });
  },
  changed: save,
  defaultModel: () => state.user.settings.default_model,
};

function note(notice: Pick<Notice, 'type' | 'title' | 'body' | 'run_id'>) {
  state.notices.unshift({ id: id(), read: false, created_at: iso(), ...notice });
}

class Refusal {
  constructor(readonly status: number, readonly body: Record<string, unknown>) {}
}
const refuse = (status: number, message: string, code: string, extra: Record<string, unknown> = {}): never => {
  throw new Refusal(status, { message, code, ...extra });
};
const found = <T,>(value: T | undefined): T => value ?? refuse(404, 'Not found.', 'not_found');
const ok = (data: unknown, status = 200): Reply => ({ status, body: { data } });
const none: Reply = { status: 204, body: null };

function page<T>(items: T[], query: URLSearchParams, size: number, present: (item: T) => unknown = (x) => x): Reply {
  const current = Math.max(1, Number(query.get('page') ?? 1));
  return { status: 200, body: { data: items.slice((current - 1) * size, current * size).map(present), meta: { current_page: current, last_page: Math.max(1, Math.ceil(items.length / size)), total: items.length } } };
}

// Prompts

const words = (query: URLSearchParams) => (query.get('q') ?? '').trim().toLowerCase();
const fullPrompt = (p: Prompt) => ({ ...p, places: placesIn(`${p.draft_system} ${p.draft_body}`) });

function listPrompts(query: URLSearchParams): Reply {
  const q = words(query);
  const category = facets().categories.find((c) => c.id === Number(query.get('category')))?.name;
  const items = state.prompts
    .filter((p) => !q || `${p.title}\n${p.description}\n${p.draft_body}`.toLowerCase().includes(q))
    .filter((p) => !query.get('category') || p.category === category)
    .filter((p) => !query.get('tag') || p.tags.includes(query.get('tag')!))
    .filter((p) => !query.get('favorite') || p.is_favorite)
    .filter((p) => !query.get('published') || p.latest_version > 0)
    .sort((a, b) => Number(b.is_favorite) - Number(a.is_favorite) || b.updated_at.localeCompare(a.updated_at));
  return page(items, query, 24, fullPrompt);
}

function facets() {
  const count = (names: string[]) => [...new Set(names)].sort().map((name) => ({ id: [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 99991, 7), name, prompts_count: names.filter((x) => x === name).length }));
  return { categories: count(state.prompts.flatMap((p) => p.category ?? [])), tags: count(state.prompts.flatMap((p) => p.tags)) };
}

function fillPrompt(prompt: Prompt, body: Record<string, unknown>): Prompt {
  if ('title' in body && !String(body.title ?? '').trim()) refuse(422, 'The title field is required.', 'invalid', { errors: { title: ['Give the prompt a title.'] } });
  for (const key of ['title', 'description', 'draft_system', 'draft_body', 'is_favorite'] as const) if (key in body) Object.assign(prompt, { [key]: body[key] ?? '' });
  if ('category' in body) prompt.category = String(body.category ?? '').trim() || null;
  if ('tags' in body) prompt.tags = [...new Set((body.tags as string[]).map((t) => t.trim().toLowerCase()).filter(Boolean))].sort();
  prompt.updated_at = iso();
  return prompt;
}

function addVersion(prompt: Prompt, version: { system: string; body: string; note: string; restored_from: number | null }): Reply {
  prompt.latest_version++;
  prompt.versions!.unshift({ ...version, number: prompt.latest_version, places: placesIn(version.system + version.body), created_at: iso() });
  Object.assign(prompt, { draft_system: version.system, draft_body: version.body, updated_at: iso() });
  return ok(fullPrompt(prompt), 201);
}

// Workflows and runs

const owned = () => ({
  prompts: Object.fromEntries(state.prompts.filter((p) => p.latest_version > 0).map((p) => [p.id, p.versions!.map((v) => v.number)])),
  connections: state.connections.map((c) => c.id),
});
const fullWorkflow = (w: Workflow, status = 200): Reply => ({ status, body: { data: w, issues: validate(w.graph, owned()) } });
const listed = ({ graph: _g, steps: _s, events: _e, ...run }: LiveRun): Run => ({ ...run, workflow: { ...run.workflow, revision: state.workflows.find((w) => w.id === run.workflow.id)?.revision ?? run.revision } });
const fullRun = (run: LiveRun): Run => ({ ...listed(run), graph: run.graph, steps: run.steps, events: run.events });

const keys = new Map<string, string>();
function begin(workflow: Workflow, graph: Graph, input: Record<string, unknown>, revision: number, key: string | undefined, old?: LiveRun, keep = false): Reply {
  const known = key && state.runs.find((r) => r.id === keys.get(key));
  if (known) return ok(fullRun(known));

  const issues = validate(graph, owned());
  if (blocks(issues)) refuse(422, `This workflow cannot run yet. ${issues.find((i) => i.level === 'error')!.message}`, 'workflow_not_ready', { issues });
  const { clean, errors } = keep ? { clean: input, errors: {} } : readInput(graph, input);
  if (Object.keys(errors).length) refuse(422, Object.values(errors)[0]![0]!, 'bad_input', { errors });
  if (state.runs.filter((r) => !isDone(r.status)).length >= 5) refuse(429, 'You already have 5 runs going. Wait for one to finish, or stop one.', 'too_many_runs');

  const run = makeRun(
    { id: makeId(now(), Math.random), workflow: { id: workflow.id, name: workflow.name, revision: workflow.revision }, trigger: old ? 'retry' : 'manual', retry_of: old?.id ?? null, revision, input: clean },
    structuredClone(graph), now(), keep ? old : undefined,
  );
  log(run, now(), 'info', keep ? `Run started again from the step that failed. ${run.steps.filter((s) => s.reused).length} finished steps are kept.` : old ? 'Run started again from the beginning.' : 'Run started by you.');
  state.runs.unshift(run);
  if (key) keys.set(key, run.id);
  workflow.runs_count++;
  advance(run, world);
  return ok(fullRun(run), 201);
}

const withLatest = (w: Workflow): Workflow => {
  const last = state.runs.find((r) => r.workflow.id === w.id);
  return { ...w, latest_run: last ? { id: last.id, status: last.status, created_at: last.created_at } : null };
};

function listRuns(query: URLSearchParams): Reply {
  const status = query.get('status');
  const q = words(query);
  return page(state.runs
    .filter((r) => !status || (status === 'active' ? !isDone(r.status) : status === 'problem' ? ['failed', 'timed_out'].includes(r.status) : r.status === status))
    .filter((r) => !query.get('trigger') || r.trigger === query.get('trigger'))
    .filter((r) => !query.get('workflow') || r.workflow.id === Number(query.get('workflow')))
    .filter((r) => !query.get('from') || r.created_at.slice(0, 10) >= query.get('from')!)
    .filter((r) => !query.get('to') || r.created_at.slice(0, 10) <= query.get('to')!)
    .filter((r) => !q || `${r.workflow.name} ${r.error ?? ''}`.toLowerCase().includes(q)), query, 25, listed);
}

// Numbers

const days = (since: number) => Array.from({ length: Math.round((Date.parse(iso().slice(0, 10)) - since) / DAY) + 1 }, (_, i) => iso(since + i * DAY).slice(0, 10));
const since = (count: number) => Date.parse(iso().slice(0, 10)) - (count - 1) * DAY;

function runsByDay(from: number): RunDay[] {
  return days(from).map((day) => {
    const runs = state.runs.filter((r) => r.created_at.startsWith(day));
    const n = (...statuses: string[]) => runs.filter((r) => statuses.includes(r.status)).length;
    return { day, succeeded: n('succeeded'), failed: n('failed', 'timed_out'), cancelled: n('cancelled') };
  });
}

function dashboard(): Reply {
  const retried = new Set(state.runs.map((r) => r.retry_of));
  const week = since(7);
  return ok({
    lines: [...state.workflows].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 6).map((w) => {
      const run = state.runs.find((r) => r.workflow.id === w.id);
      return { id: w.id, name: w.name, graph: run?.graph ?? w.graph, run: run ? { id: run.id, status: run.status, created_at: run.created_at, duration_ms: run.duration_ms, steps: Object.fromEntries(run.steps.map((s) => [s.node_id, s.status])) } : null };
    }),
    active: state.runs.filter((r) => !isDone(r.status)).slice(0, 5).map(listed),
    recent: state.runs.slice(0, 8).map(listed),
    problems: state.runs.filter((r) => ['failed', 'timed_out'].includes(r.status) && !retried.has(r.id) && Date.parse(r.created_at) >= week).slice(0, 5).map(listed),
    week: runsByDay(week),
    counts: { workflows: state.workflows.length, prompts: state.prompts.length, runs: state.runs.length },
  });
}

function usage(query: URLSearchParams): Reply {
  const from = since(Number(query.get('days') ?? 30));
  const rows = state.usage.filter((u) => Date.parse(u.at) >= from);
  const sum = (list: typeof rows): Sums => list.reduce((s, u) => ({ calls: s.calls + 1, input_tokens: s.input_tokens + u.input_tokens, output_tokens: s.output_tokens + u.output_tokens, cost_micros: 0, unpriced: 0 }), { calls: 0, input_tokens: 0, output_tokens: 0, cost_micros: 0, unpriced: 0 });
  const by = <K extends string>(key: (u: (typeof rows)[number]) => K | undefined) => [...Map.groupBy(rows.filter((u) => key(u) !== undefined), key)].map(([k, list]) => ({ k: k!, ...sum(list) })).sort((a, b) => b.input_tokens + b.output_tokens - a.input_tokens - a.output_tokens);
  const runs = state.runs.filter((r) => Date.parse(r.created_at) >= from && isDone(r.status));
  const times = runs.filter((r) => r.status === 'succeeded').map((r) => r.duration_ms!).sort((a, b) => a - b);
  const workflowOf = new Map(state.runs.map((r) => [r.id, r.workflow]));
  return ok({
    from: iso(from).slice(0, 10), totals: sum(rows),
    days: days(from).map((day) => ({ day, ...sum(rows.filter((u) => u.at.startsWith(day))) })),
    models: by((u) => u.model).map(({ k, ...s }) => ({ provider: 'demo', model: k, ...s })),
    sources: by((u) => u.source).map(({ k, ...s }) => ({ source: k, ...s })),
    workflows: by((u) => (u.run_id ? workflowOf.get(u.run_id)?.name : undefined)).map(({ k, ...s }) => ({ id: state.workflows.find((w) => w.name === k)?.id ?? 0, name: k, ...s })),
    runs: { by_status: Object.fromEntries([...Map.groupBy(runs, (r) => r.status)].map(([s, list]) => [s, list.length])), by_day: runsByDay(from), median_ms: times[Math.floor(times.length / 2)] ?? null },
  });
}

const tokensToday = () => state.usage.filter((u) => u.at.startsWith(iso().slice(0, 10))).reduce((n, u) => n + u.input_tokens + u.output_tokens, 0);
const keyStatus = () => ok({ provider: 'demo', own_key: state.key, tokens_today: tokensToday() });
const chatOnly = ({ messages: _m, ...chat }: State['chats'][number]) => chat;
const NOT_HERE = 'This is the browser demo. It never stores or uses a key, so use the real app for this.';

type Handler = (args: { match: string[]; query: URLSearchParams; body: Record<string, any>; key?: string }) => Reply;
const byId = <T extends { id: number }>(list: T[], text: string | undefined) => found(list.find((x) => x.id === Number(text)));

const routes: [string, RegExp, Handler][] = [
  ['GET', /^\/meta$/, () => ok({ registration_open: true, prices_checked_on: PRICES_FROM, max_daily_token_limit: 2_000_000, max_wait_seconds: 120, models: [
    { id: 'gpt-6-luna', label: 'GPT-6 Luna', input: 0.1, output: 0.5 }, { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', input: 1, output: 5 }, { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', input: 2, output: 10 }] })],
  ['POST', /^\/auth\/(login|register)$/, ({ match, body }) => {
    if (match[1] === 'register' && String(body.password ?? '').length < 10) refuse(422, 'The password should have at least 10 characters.', 'invalid', { errors: { password: ['The password should have at least 10 characters.'] } });
    if (match[1] === 'register' && body.name) state.user.name = String(body.name);
    state.signedIn = true;
    return { status: 200, body: { token: 'demo', expires_at: iso(now() + DAY), user: state.user } };
  }],
  ['POST', /^\/auth\/logout$/, () => { state.signedIn = false; return none; }],
  ['GET', /^\/me$/, () => ok(state.user)],
  ['PATCH', /^\/me$/, ({ body }) => { state.user = { ...state.user, name: body.name ?? state.user.name, settings: { ...state.user.settings, ...body.settings } }; return ok(state.user); }],
  ['PUT', /^\/me\/password$/, () => refuse(422, 'The browser demo has no password to change.', 'demo')],
  ['DELETE', /^\/me$/, () => { state = { ...makeSeed(), signedIn: false }; return none; }],
  ['GET', /^\/dashboard$/, dashboard],
  ['GET', /^\/usage$/, ({ query }) => usage(query)],

  ['GET', /^\/prompts$/, ({ query }) => listPrompts(query)],
  ['GET', /^\/prompts\/facets$/, () => ok(facets())],
  ['POST', /^\/prompts$/, ({ body }) => {
    const prompt = fillPrompt({ id: id(), title: '', description: '', category: null, tags: [], is_favorite: false, draft_system: '', draft_body: '', places: [], latest_version: 0, versions: [], updated_at: iso() }, { title: '', ...body });
    state.prompts.unshift(prompt);
    return ok(fullPrompt(prompt), 201);
  }],
  ['GET', /^\/prompts\/(\d+)$/, ({ match }) => ok(fullPrompt(byId(state.prompts, match[1])))],
  ['PATCH', /^\/prompts\/(\d+)$/, ({ match, body }) => ok(fullPrompt(fillPrompt(byId(state.prompts, match[1]), body)))],
  ['DELETE', /^\/prompts\/(\d+)$/, ({ match }) => { const p = byId(state.prompts, match[1]); state.prompts = state.prompts.filter((x) => x !== p); return none; }],
  ['POST', /^\/prompts\/(\d+)\/versions$/, ({ match, body }) => {
    const p = byId(state.prompts, match[1]);
    const last = p.versions![0];
    if (!p.draft_body.trim()) refuse(422, 'Write the prompt before you publish it.', 'empty_prompt');
    if (last?.body === p.draft_body && last.system === p.draft_system) refuse(409, `The draft is the same as version ${last.number}.`, 'nothing_changed');
    return addVersion(p, { system: p.draft_system, body: p.draft_body, note: String(body?.note ?? ''), restored_from: null });
  }],
  ['POST', /^\/prompts\/(\d+)\/versions\/(\d+)\/restore$/, ({ match }) => {
    const p = byId(state.prompts, match[1]);
    const old = found(p.versions!.find((v) => v.number === Number(match[2])));
    if (old.number === p.latest_version) refuse(409, `Version ${old.number} is already the newest.`, 'nothing_changed');
    return addVersion(p, { system: old.system, body: old.body, note: '', restored_from: old.number });
  }],

  ['GET', /^\/chats$/, ({ query }) => page([...state.chats].sort((a, b) => b.updated_at.localeCompare(a.updated_at)), query, 30, chatOnly)],
  ['POST', /^\/chats$/, ({ body }) => {
    const chat = { id: id(), title: body?.title ?? 'New chat', model: body?.model ?? state.user.settings.default_model, system: body?.system ?? '', updated_at: iso(), messages: [] };
    state.chats.unshift(chat);
    return ok(chat, 201);
  }],
  ['GET', /^\/chats\/(\d+)$/, ({ match }) => ok(byId(state.chats, match[1]))],
  ['PATCH', /^\/chats\/(\d+)$/, ({ match, body }) => { const chat = byId(state.chats, match[1]); Object.assign(chat, body, { updated_at: iso() }); return ok(chatOnly(chat)); }],
  ['DELETE', /^\/chats\/(\d+)$/, ({ match }) => { const chat = byId(state.chats, match[1]); state.chats = state.chats.filter((c) => c !== chat); return none; }],

  ['GET', /^\/workflows$/, ({ query }) => page(state.workflows.filter((w) => w.name.toLowerCase().includes(words(query))).map(withLatest).sort((a, b) => b.updated_at.localeCompare(a.updated_at)), query, 24)],
  ['POST', /^\/workflows$/, ({ body }) => {
    if (!String(body.name ?? '').trim()) refuse(422, 'Give the workflow a name.', 'invalid', { errors: { name: ['Give the workflow a name.'] } });
    const graph: Graph = body.graph ?? { nodes: [{ id: 'start', type: 'start', label: 'Start', position: { x: 0, y: 0 }, config: { fields: [] } }], edges: [] };
    const workflow: Workflow = { id: id(), name: body.name, description: body.description ?? '', graph, revision: 1, runs_count: 0, webhook_enabled: false, latest_run: null, updated_at: iso() };
    state.workflows.unshift(workflow);
    return fullWorkflow(workflow, 201);
  }],
  ['GET', /^\/workflows\/(\d+)$/, ({ match }) => fullWorkflow(withLatest(byId(state.workflows, match[1])))],
  ['PATCH', /^\/workflows\/(\d+)$/, ({ match, body }) => {
    const w = byId(state.workflows, match[1]);
    if (body.revision !== w.revision) refuse(409, 'This workflow was changed somewhere else. Load the newer one, or keep a copy of yours.', 'changed_elsewhere', { revision: w.revision });
    for (const key of ['name', 'description', 'graph'] as const) if (key in body) Object.assign(w, { [key]: structuredClone(body[key]) });
    Object.assign(w, { revision: w.revision + 1, updated_at: iso() });
    for (const run of state.runs) if (run.workflow.id === w.id) run.workflow.name = w.name;
    return fullWorkflow(withLatest(w));
  }],
  ['DELETE', /^\/workflows\/(\d+)$/, ({ match }) => {
    const w = byId(state.workflows, match[1]);
    if (state.runs.some((r) => r.workflow.id === w.id && !isDone(r.status))) refuse(409, 'A run of this workflow is still going. Stop it first.', 'still_running');
    state.workflows = state.workflows.filter((x) => x !== w);
    state.runs = state.runs.filter((r) => r.workflow.id !== w.id);
    return none;
  }],
  ['POST', /^\/workflows\/(\d+)\/duplicate$/, ({ match }) => {
    const w = byId(state.workflows, match[1]);
    const copy: Workflow = { ...structuredClone(w), id: id(), name: `${w.name} (copy)`, revision: 1, runs_count: 0, webhook_enabled: false, latest_run: null, updated_at: iso() };
    copy.graph.nodes.forEach((n) => { n.position.x = Math.round(n.position.x / GRID) * GRID; });
    state.workflows.unshift(copy);
    return fullWorkflow(copy, 201);
  }],
  ['GET', /^\/workflows\/(\d+)\/timings$/, ({ match }) => ok(state.runs.filter((r) => r.workflow.id === Number(match[1]) && isDone(r.status)).slice(0, 20).map((r) => ({
    id: r.id, status: r.status, created_at: r.created_at, duration_ms: r.duration_ms,
    steps: r.steps.filter((s) => s.started_at && !s.reused).map((s) => ({ node_id: s.node_id, label: s.label, status: s.status, from: Date.parse(s.started_at!) - Date.parse(r.started_at!), to: Date.parse(s.finished_at ?? r.finished_at!) - Date.parse(r.started_at!) })),
  })))],
  ['POST', /^\/workflows\/(\d+)\/runs$/, ({ match, body, key }) => { const w = byId(state.workflows, match[1]); return begin(w, w.graph, body.input ?? {}, w.revision, key); }],
  ['GET', /^\/workflows\/(\d+)\/hook$/, ({ match }) => ok(state.hooks[Number(match[1])] ?? null)],
  ['POST', /^\/workflows\/(\d+)\/hook$/, ({ match }) => {
    const w = byId(state.workflows, match[1]);
    const hook = state.hooks[w.id] ??= { url: `https://your-server.example/api/v1/hooks/${crypto.randomUUID()}`, enabled: true, last_used_at: null };
    hook.enabled = w.webhook_enabled = true;
    return ok({ ...hook, secret: 'whsec_demo_secret_that_opens_nothing' }, 201);
  }],
  ['PATCH', /^\/workflows\/(\d+)\/hook$/, ({ match, body }) => { const w = byId(state.workflows, match[1]); const hook = found(state.hooks[w.id]); hook.enabled = w.webhook_enabled = body.enabled; return ok(hook); }],
  ['DELETE', /^\/workflows\/(\d+)\/hook$/, ({ match }) => { const w = byId(state.workflows, match[1]); delete state.hooks[w.id]; w.webhook_enabled = false; return none; }],

  ['GET', /^\/runs$/, ({ query }) => listRuns(query)],
  ['GET', /^\/runs\/(\w+)$/, ({ match }) => ok(fullRun(found(state.runs.find((r) => r.id === match[1]))))],
  ['POST', /^\/runs\/(\w+)\/cancel$/, ({ match }) => { const run = found(state.runs.find((r) => r.id === match[1])); return cancel(run, world) ? ok(fullRun(run)) : refuse(409, 'This run has already ended.', 'already_ended'); }],
  ['POST', /^\/runs\/(\w+)\/retry$/, ({ match, body, key }) => {
    const old = found(state.runs.find((r) => r.id === match[1]));
    const w = byId(state.workflows, String(old.workflow.id));
    if (!isDone(old.status)) refuse(409, 'This run is still going. Stop it first.', 'still_running');
    return body.from === 'failed' ? begin(w, old.graph, old.input, old.revision, key, old, true) : begin(w, w.graph, old.input, w.revision, key, old);
  }],

  ['GET', /^\/ai-key$/, keyStatus],
  ['PUT', /^\/ai-key$/, () => refuse(422, NOT_HERE, 'demo', { errors: { key: [NOT_HERE] } })],
  ['POST', /^\/ai-key\/check$/, () => refuse(409, 'There is no key to check. Demo answers are on.', 'demo')],
  ['DELETE', /^\/ai-key$/, () => none],
  ['GET', /^\/connections$/, () => ok(state.connections)],
  ['POST', /^\/connections$/, ({ body }) => {
    let host = '';
    try { host = new URL(body.url).host; } catch { refuse(422, 'This is not a complete web address. It should start with https://.', 'bad_url', { errors: { url: ['This is not a complete web address. It should start with https://.'] } }); }
    const connection = { id: id(), name: String(body.name), host, last_ok_at: null };
    state.connections.push(connection);
    return ok({ ...connection, secret: 'whsec_demo_secret_that_opens_nothing' }, 201);
  }],
  ['DELETE', /^\/connections\/(\d+)$/, ({ match }) => { state.connections = state.connections.filter((c) => c.id !== Number(match[1])); return none; }],
  ['POST', /^\/connections\/(\d+)\/test$/, () => refuse(422, 'The browser demo cannot call n8n. On a real server this sends a signed test message.', 'demo')],
  ['GET', /^\/notifications$/, () => ({ status: 200, body: { data: state.notices.slice(0, 40), unread: state.notices.filter((n) => !n.read).length } })],
  ['POST', /^\/notifications\/read$/, ({ body }) => { for (const n of state.notices) if (!body?.id || n.id === body.id) n.read = true; return { status: 200, body: { unread: state.notices.filter((n) => !n.read).length } }; }],
];

function handle({ method, path, body, key }: Send): Reply {
  const url = new URL(path, 'http://demo');
  for (const [verb, pattern, handler] of routes) {
    const match = verb === method && pattern.exec(url.pathname);
    if (!match) continue;
    try {
      const reply = handler({ match: [...match], query: url.searchParams, body: (body ?? {}) as Record<string, any>, key });
      if (method !== 'GET') save();
      return structuredClone(reply);
    } catch (refusal) {
      if (refusal instanceof Refusal) return { status: refusal.status, body: refusal.body };
      throw refusal;
    }
  }
  return { status: 404, body: { message: 'Not found.', code: 'not_found' } };
}

const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((done, stop) => {
  const timer = setTimeout(done, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); stop(new DOMException('Stopped', 'AbortError')); });
});

export const demoServer: Transport = {
  async send(request) {
    await pause(request.method === 'GET' ? 15 : 90, request.signal);
    return handle(request);
  },

  async stream(path, body, _token, onEvent, signal) {
    const chat = byId(state.chats, /(\d+)\/messages$/.exec(path)?.[1]);
    const content = String((body as { content: string }).content);
    const message = (role: 'user' | 'assistant', text: string, tokens: number | null) => ({ id: id(), role, content: text, status: 'complete' as const, error: null, provider: tokens ? 'demo' : null, tokens, created_at: iso() });

    const question = message('user', content, null);
    chat.messages.push(question);
    if (chat.title === 'New chat') chat.title = content.replace(/\s+/g, ' ').slice(0, 60);
    onEvent('message', question);

    const result = answer(chat.system, chat.messages.map((m) => m.content));
    await pause(350, signal);
    for (const word of result.text.split(/(?<=\s)/)) {
      onEvent('text', { text: word });
      await pause(28, signal);
    }
    const done = message('assistant', result.text, result.input + result.output);
    chat.messages.push(done);
    chat.updated_at = iso();
    recordUse(state, null, 'chat', chat.model, result.input, result.output, now());
    save();
    onEvent('done', { message: done, chat: chatOnly(chat) });
  },
};

export const demoSignedIn = () => state.signedIn;
export const demoUser = () => structuredClone(state.user);

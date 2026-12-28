import type { AiKeyStatus, ChatMessage, ChatSession, Connection, Graph, Hook, Notice, Prompt, User, Workflow } from '@/api/types';
import messages from '../../../contract/messages.json';
import prompts from '../../../contract/prompts.json';
import starters from '../../../contract/starters.json';
import { placesIn } from '@/workflow/template';
import { advance, Failure, makeRun, readInput, type LiveRun, type World } from './engine';

export interface UsageRow { run_id: string | null; source: string; provider: string; model: string; input_tokens: number; output_tokens: number; cost_micros: number; at: string }

export interface State {
  version: number;
  signedIn: boolean;
  nextId: number;
  user: User;
  key: AiKeyStatus['own_key'];
  prompts: Prompt[];
  workflows: Workflow[];
  hooks: Record<number, Hook>;
  connections: Connection[];
  runs: LiveRun[];
  chats: (ChatSession & { messages: ChatMessage[] })[];
  notices: Notice[];
  usage: UsageRow[];
}

export const VERSION = 1;
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

/** A stand-in for the web. Every other address says that the demo cannot reach it. */
export function demoWeb(url: string): { status: number; body: unknown } {
  const { host, pathname } = new URL(url);
  if (host !== 'api.github.com') throw new Failure(`The browser demo cannot call ${host}. On a real server this step calls it.`);
  const project = decodeURIComponent(pathname).toLowerCase().replace('/repos/', '');
  const known: Record<string, unknown> = {
    'laravel/framework': { full_name: 'laravel/framework', description: 'The Laravel Framework.', language: 'PHP', stargazers_count: 34000 },
    'facebook/react': { full_name: 'facebook/react', description: 'The library for web and native user interfaces.', language: 'JavaScript', stargazers_count: 240000 },
  };
  return known[project] ? { status: 200, body: known[project] } : { status: 404, body: { message: 'Not Found' } };
}

/** Numbers that look random and are the same on every visit. */
export function dice(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export const makeId = (at: number, random: () => number) => {
  const letters = '0123456789abcdefghjkmnpqrstvwxyz';
  let time = '';
  for (let i = 0, t = at; i < 10; i++, t = Math.floor(t / 32)) time = letters[t % 32] + time;
  return time + Array.from({ length: 16 }, () => letters[Math.floor(random() * 32)]).join('');
};

export function recordUse(state: State, run: LiveRun | null, source: string, model: string, input: number, output: number, at: number) {
  state.usage.push({ run_id: run?.id ?? null, source, provider: 'demo', model, input_tokens: input, output_tokens: output, cost_micros: 0, at: iso(at) });
  if (run) run.usage.tokens += input + output;
}

export function makeSeed(now = Date.now()): State {
  const random = dice(20261228);
  const state: State = {
    version: VERSION, signedIn: true, nextId: 100,
    user: { id: 1, name: 'Demo visitor', email: 'demo@example.com', settings: { daily_token_limit: 100_000, default_model: 'gpt-6-luna', notify_on_success: true } },
    key: null, prompts: [], workflows: [], hooks: {}, runs: [], chats: [], notices: [], usage: [],
    connections: [{ id: 1, name: 'n8n (stand-in)', host: 'n8n.example.com', last_ok_at: iso(now - DAY) }],
  };

  state.prompts = prompts.map((p, i) => {
    const latest = p.versions.at(-1);
    const draft = p.draft ?? latest?.body ?? '';
    const system = latest?.system ?? '';
    return {
      id: i + 1, title: p.title, description: p.description, category: p.category, tags: p.tags, is_favorite: p.is_favorite,
      draft_system: system, draft_body: draft, places: placesIn(system + draft), latest_version: p.versions.length,
      versions: p.versions.map((v, n) => ({ number: n + 1, system: v.system, body: v.body, places: placesIn(v.system + v.body), note: v.note, restored_from: null, created_at: iso(now - (12 - n * 4) * DAY - i * 3_600_000) })).reverse(),
      updated_at: iso(now - (i + 1) * 7_000_000),
    };
  });

  state.workflows = starters.map((s, i) => {
    const graph = structuredClone(s.graph) as unknown as Graph;
    for (const node of graph.nodes) {
      if (node.type === 'n8n') node.config.connection_id = 1;
      if (node.id === 'reply') node.config = { prompt_id: 1, prompt_version: null, variables: [{ name: 'customer', value: '{{start.customer}}' }, { name: 'message', value: '{{start.message}}' }], answer: 'text', max_tokens: 500, retries: 2 };
    }
    return { id: i + 1, name: s.name, description: s.description, graph, revision: 1, runs_count: 0, webhook_enabled: i === 0, latest_run: null, updated_at: iso(now - i * DAY) };
  });
  state.hooks[1] = { url: 'https://your-server.example/api/v1/hooks/7c1d9a52-2f5e-4c0b-9a39-1b7f3f1c2d10', enabled: true, last_used_at: null };

  history(state, now, random);

  const asked = now - 2 * DAY;
  state.chats = [{
    id: 1, title: 'What can a workflow do?', model: 'gpt-6-luna', system: 'Answer in simple words.', updated_at: iso(asked),
    messages: [
      { id: 1, role: 'user', content: 'What can a workflow do that this chat cannot?', status: 'complete', error: null, provider: null, tokens: null, created_at: iso(asked) },
      { id: 2, role: 'assistant', content: 'Demo answer, no AI model was called. I read 9 words. The main part is: “What can a workflow do that this chat cannot?” Add an OpenAI key in Settings to get a real answer here.', status: 'complete', error: null, provider: 'demo', tokens: 70, created_at: iso(asked) },
    ],
  }];
  recordUse(state, null, 'chat', 'gpt-6-luna', 18, 52, asked);
  return state;
}

/** Two weeks of runs, done by the real demo engine on a clock that runs ahead. */
function history(state: State, now: number, random: () => number) {
  let clock = now;
  const queue: { at: number; action: () => void }[] = [];
  let n8nDown = false;
  const world: World = {
    now: () => Math.round(clock),
    pause: (node) => ({ ai: 900 + random() * 1900, http: 240 + random() * 700, n8n: 300 + random() * 500 })[node.type as string] ?? 15 + random() * 60,
    later: (action, ms) => void queue.push({ at: clock + ms, action }),
    call: (_method, url) => demoWeb(url),
    n8n: () => ({ name: 'n8n (stand-in)', status: n8nDown ? 503 : 200, body: { received: !n8nDown } }),
    prompt: (id, version) => {
      const prompt = state.prompts.find((p) => p.id === id)!;
      const v = prompt.versions!.find((x) => x.number === (version ?? prompt.latest_version))!;
      return { title: prompt.title, ...v };
    },
    used: (run, model, input, output) => recordUse(state, run as LiveRun, 'run', model, input, output, clock),
    notify: (run, title, body) => void state.notices.push({ id: state.nextId++, type: 'workflow', title, body, run_id: run.id, read: true, created_at: iso(clock) }),
    finished: (run) => {
      const failed = run.status === 'failed';
      if (failed || clock > now - DAY) state.notices.push({ id: state.nextId++, type: failed ? 'run_failed' : 'run_succeeded', title: `${run.workflow.name} ${failed ? 'failed' : 'finished'}`, body: run.error ?? '', run_id: run.id, read: clock < now - DAY / 2, created_at: iso(clock) });
    },
    changed: () => {},
    defaultModel: () => 'gpt-6-luna',
  };

  const go = (at: number, workflowId: number, input: Record<string, unknown>, options: { trigger?: 'manual' | 'webhook' | 'retry'; retryOf?: LiveRun; down?: boolean } = {}) => {
    clock = at;
    n8nDown = options.down ?? false;
    const workflow = state.workflows.find((w) => w.id === workflowId)!;
    const run = makeRun(
      { id: makeId(Math.round(at), random), workflow: { id: workflow.id, name: workflow.name, revision: 1 }, trigger: options.trigger ?? 'manual', retry_of: options.retryOf?.id ?? null, revision: 1, input: readInput(workflow.graph, input).clean },
      structuredClone(workflow.graph), Math.round(at), options.retryOf,
    );
    run.events.push({ seq: 1, level: 'info', node_id: null, at: iso(at), message: options.retryOf ? `Run started again from the step that failed. ${run.steps.filter((s) => s.reused).length} finished steps are kept.` : options.trigger === 'webhook' ? 'Run started by a webhook.' : 'Run started by you.' });
    advance(run, world);
    while (queue.length) {
      queue.sort((a, b) => a.at - b.at);
      const next = queue.shift()!;
      clock = next.at;
      next.action();
    }
    state.runs.unshift(run);
    workflow.runs_count++;
    workflow.latest_run = { id: run.id, status: run.status, created_at: run.created_at };
    return run;
  };

  const hour = 3_600_000;
  for (let day = 13; day >= 1; day--) {
    const start = now - day * DAY;
    messages.forEach((m, i) => {
      if ((i + day) % 3 === 0) go(start + i * hour * 0.7, 1, m, { trigger: i % 2 ? 'manual' : 'webhook' });
    });
    if (day % 3 === 1) go(start + 5 * hour, 2, day % 2 ? { owner: 'laravel', repository: 'framework' } : { owner: 'facebook', repository: 'react' });
    if (day % 4 === 2) go(start + 6 * hour, 3, { name: ['Youssef', 'Meryem', 'Paul'][day % 3], interest: 'the evening course' });
  }
  const down = go(now - 5 * DAY, 3, { name: 'Sofia', interest: 'the photo class' }, { down: true });
  go(now - 5 * DAY + 20 * 60_000, 3, down.input, { trigger: 'retry', retryOf: down });
  go(now - 5 * hour, 3, { name: 'Imane', interest: 'the evening course' });
  go(now - 3 * hour, 2, { owner: 'laravel', repository: 'framwork' });
  go(now - 42 * 60_000, 1, messages[0]!, { trigger: 'webhook' });

  state.runs.sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const w of state.workflows) {
    const last = state.runs.find((r) => r.workflow.id === w.id)!;
    w.latest_run = { id: last.id, status: last.status, created_at: last.created_at };
  }
  state.notices.sort((a, b) => b.created_at.localeCompare(a.created_at));
  state.notices.splice(30);
}

import type { Branch, Graph, GraphNode, Row, Run, RunStatus, RunStep, StepStatus } from '@/api/types';
import { into, order } from '@/workflow/graph';
import { labelOf } from '@/workflow/steps';
import { SKIPPED, Template, toText } from '@/workflow/template';
import { answer } from './ai';

/**
 * The run engine of the browser demo. It follows backend/app/Workflows/RunEngine.php:
 * a step waits until every line into it is settled, and runs when at least one of them is live.
 * Both are tested against contract/runs.json.
 */
export class Failure extends Error {
  constructor(message: string, readonly retryable = false) {
    super(message);
  }
}

export interface Outcome {
  output: Record<string, unknown>;
  input?: Record<string, unknown>;
  note?: string;
}

/** What the engine cannot do alone. The demo server fills this in. */
export interface World {
  now(): number;
  /** How long a step takes, so that a run can be watched. */
  pause(node: GraphNode): number;
  later(action: () => void, ms: number): void;
  call(method: string, url: string, fields: Record<string, unknown>): { status: number; body: unknown };
  n8n(id: number, fields: Record<string, unknown>): { name: string; status: number; body: unknown };
  prompt(id: number, version: number | null): { title: string; number: number; system: string; body: string };
  used(run: Run, model: string, input: number, output: number): void;
  notify(run: Run, title: string, message: string, node: string): void;
  finished(run: Run): void;
  changed(): void;
  defaultModel(): string;
}

export type LiveRun = Run & { graph: Graph; steps: RunStep[]; events: NonNullable<Run['events']>; usage: NonNullable<Run['usage']> };

const DONE: StepStatus[] = ['succeeded', 'failed', 'skipped', 'cancelled'];
const iso = (ms: number) => new Date(ms).toISOString();

export function makeRun(base: Pick<Run, 'id' | 'workflow' | 'trigger' | 'retry_of' | 'revision' | 'input'>, graph: Graph, now: number, keep?: LiveRun): LiveRun {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  return {
    ...base, status: 'queued', output: null, error: null, error_node: null,
    created_at: iso(now), started_at: iso(now), finished_at: null, duration_ms: null, graph,
    steps: order(graph).map((id) => {
      const node = nodes.get(id)!;
      const old = keep?.steps.find((s) => s.node_id === id && s.status === 'succeeded');
      return {
        node_id: id, type: node.type, label: labelOf(node), status: old ? 'succeeded' : 'pending', attempt: 0, reused: !!old,
        input: old?.input ?? null, output: old?.output ?? null, error: null, available_at: null,
        started_at: old ? iso(now) : null, finished_at: old ? iso(now) : null, duration_ms: old ? 0 : null,
      };
    }),
    events: [], usage: { tokens: 0, cost_micros: 0, demo: true },
  };
}

export const isDone = (status: RunStatus) => !['queued', 'running'].includes(status);

export function log(run: LiveRun, at: number, level: 'info' | 'warning' | 'error', message: string, node: string | null = null) {
  run.events.push({ seq: run.events.length + 1, level, node_id: node, message, at: iso(at) });
}

export function advance(run: LiveRun, world: World): void {
  if (isDone(run.status)) return;
  const failed = run.steps.find((s) => s.status === 'failed');
  if (failed) return finish(run, world, 'failed', `${failed.label}: ${failed.error}`, failed.node_id);

  const byId = new Map(run.steps.map((s) => [s.node_id, s]));
  for (const step of run.steps) {
    if (step.status !== 'pending') continue;
    const lines = into(run.graph, step.node_id).map((e) => lineState(e.branch, byId.get(e.source)));
    if (lines.includes('open')) continue;
    if (step.type === 'start' || lines.includes('live')) {
      step.status = 'queued';
      world.later(() => execute(run, step, world), 0);
    } else {
      step.status = 'skipped';
      step.finished_at = iso(world.now());
      log(run, world.now(), 'info', `Skipped “${step.label}”, its path was not taken.`, step.node_id);
    }
  }
  if (run.steps.every((s) => DONE.includes(s.status))) finish(run, world, 'succeeded');
  world.changed();
}

export function cancel(run: LiveRun, world: World): boolean {
  if (isDone(run.status)) return false;
  finish(run, world, 'cancelled', 'You stopped this run.');
  world.changed();
  return true;
}

function lineState(branch: Branch, source: RunStep | undefined): 'live' | 'dead' | 'open' {
  if (!source || ['skipped', 'cancelled', 'failed'].includes(source.status)) return 'dead';
  if (source.status !== 'succeeded') return 'open';
  return branch === null || branch === (source.output?.answer ? 'yes' : 'no') ? 'live' : 'dead';
}

function execute(run: LiveRun, step: RunStep, world: World): void {
  if (isDone(run.status) || step.status !== 'queued') return;
  const node = run.graph.nodes.find((n) => n.id === step.node_id)!;
  run.status = 'running';
  step.status = step.type === 'wait' ? 'waiting' : 'running';
  step.attempt = step.type === 'wait' ? 1 : step.attempt + 1;
  step.started_at ??= iso(world.now());
  if (step.type === 'wait') {
    step.available_at = iso(world.now() + Number(node.config.seconds) * 1000);
    log(run, world.now(), 'info', `“${step.label}” waits ${node.config.seconds} s.`, step.node_id);
  }
  world.changed();

  world.later(() => {
    // The run may have been stopped while this step was busy. A late answer changes nothing.
    if (isDone(run.status) || !['running', 'waiting'].includes(step.status)) return;

    const values = Object.fromEntries(run.steps.map((s) => [s.node_id, s.status === 'succeeded' ? s.output ?? {} : s.status === 'skipped' ? SKIPPED : null]));
    const template = new Template(values);
    try {
      const result = perform(node, run, template, world);
      for (const place of template.missing) log(run, world.now(), 'warning', `{{${place}}} had no value, so it was left empty.`, step.node_id);
      settle(step, world.now(), 'succeeded', result);
      log(run, world.now(), 'info', `“${step.label}” is done.${result.note ? ` ${result.note}.` : ''}`, step.node_id);
    } catch (cause) {
      const problem = cause instanceof Failure ? cause : new Failure('Something went wrong in the demo.');
      const retries = Math.min(Math.max(Number(node.config.retries ?? 0), 0), 3);
      step.error = problem.message;
      if (problem.retryable && step.attempt <= retries) {
        const wait = 2 ** step.attempt;
        step.status = 'queued';
        log(run, world.now(), 'warning', `“${step.label}” did not work: ${problem.message} Trying again in ${wait} s (try ${step.attempt + 1} of ${retries + 1}).`, step.node_id);
        world.changed();
        world.later(() => execute(run, step, world), wait * 1000);
        return;
      }
      settle(step, world.now(), 'failed');
      step.error = problem.message;
      log(run, world.now(), 'error', `“${step.label}” failed: ${problem.message}`, step.node_id);
    }
    advance(run, world);
  }, world.pause(node));
}

function settle(step: RunStep, now: number, status: StepStatus, result?: Outcome) {
  step.status = status;
  step.finished_at = iso(now);
  step.duration_ms = step.started_at ? now - Date.parse(step.started_at) : 0;
  step.error = null;
  if (result) {
    step.output = result.output;
    step.input = result.input ?? {};
  }
}

function finish(run: LiveRun, world: World, status: RunStatus, error: string | null = null, node: string | null = null) {
  const now = world.now();
  for (const step of run.steps) {
    if (!DONE.includes(step.status)) {
      step.status = 'cancelled';
      step.finished_at = iso(now);
    }
  }
  if (status === 'succeeded') run.output = Object.assign({}, ...run.steps.filter((s) => s.type === 'result' && s.status === 'succeeded').map((s) => s.output));
  Object.assign(run, { status, error, error_node: node, finished_at: iso(now), duration_ms: now - Date.parse(run.started_at!) });
  if (status === 'succeeded') log(run, now, 'info', 'Run finished.');
  else if (status === 'cancelled') log(run, now, 'warning', 'Run stopped by you.');
  else log(run, now, 'error', 'Run failed.');
  world.finished(run);
}

function rows(list: Row[] | undefined, template: Template): Record<string, unknown> {
  return Object.fromEntries((list ?? []).filter((r) => r.name?.trim()).map((r) => [r.name, template.value(r.value ?? '')]));
}

function perform(node: GraphNode, run: LiveRun, template: Template, world: World): Outcome {
  const c = node.config;
  const text = (key: string) => template.text(String(c[key] ?? ''));

  switch (node.type) {
    case 'start':
      return { output: run.input };
    case 'text':
      return { output: { text: text('text') } };
    case 'wait':
      return { output: { seconds: Number(c.seconds) }, input: { seconds: Number(c.seconds) } };
    case 'result':
      return { output: rows(c.fields, template) };
    case 'notify': {
      const title = text('title');
      const message = text('message');
      world.notify(run, title, message, node.id);
      return { output: { title }, input: { title, message } };
    }
    case 'condition': {
      const left = template.value(String(c.left ?? ''));
      const right = template.value(String(c.right ?? ''));
      const yes = compare(left, String(c.operator), right);
      return { output: { answer: yes }, input: { left, operator: c.operator, right }, note: `Answer: ${yes ? 'yes' : 'no'}` };
    }
    case 'ai': {
      let system = text('system');
      let prompt = text('prompt');
      let from: string | null = null;
      if (c.prompt_id) {
        const own = new Template(rows(c.variables, template));
        const version = world.prompt(Number(c.prompt_id), c.prompt_version ? Number(c.prompt_version) : null);
        system = own.text(version.system);
        prompt = own.text(version.body);
        from = `${version.title}, version ${version.number}`;
      }
      const model = String(c.model || world.defaultModel());
      const result = answer(system, [prompt], c.answer === 'fields' ? c.fields : []);
      world.used(run, model, result.input, result.output);
      return {
        output: result.data ?? { text: result.text },
        input: { prompt, system, model, provider: 'demo', from },
        note: `Demo answer, no model was called, ${result.input + result.output} tokens`,
      };
    }
    case 'http': {
      const method = String(c.method ?? 'GET');
      const url = String(c.url).trim().replace(/\{\{[^}]*\}\}/g, (place) => encodeURIComponent(template.text(place)));
      const fields = rows(c.fields, template);
      const result = world.call(method, url, fields);
      failOnStatus(result.status, new URL(url).host);
      return { output: result, input: { method, url, fields }, note: `Answered ${result.status}` };
    }
    case 'n8n': {
      const fields = rows(c.fields, template);
      const { name, ...result } = world.n8n(Number(c.connection_id), fields);
      failOnStatus(result.status, name);
      return { output: result, input: { connection: name, fields }, note: `${name} answered ${result.status}` };
    }
  }
}

function failOnStatus(status: number, host: string) {
  if (status >= 400) throw new Failure(`${host} answered with error ${status}.`, status >= 500 || [408, 425, 429].includes(status));
}

export function compare(left: unknown, operator: string, right: unknown): boolean {
  const a = toText(left).trim().toLowerCase();
  const b = toText(right).trim().toLowerCase();
  const numeric = a !== '' && b !== '' && Number.isFinite(Number(a)) && Number.isFinite(Number(b));
  switch (operator) {
    case 'greater_than':
    case 'less_than':
      if (!numeric) throw new Failure(`“${a}” and “${b}” cannot be compared as numbers.`);
      return operator === 'greater_than' ? Number(a) > Number(b) : Number(a) < Number(b);
    case 'equals':
      return numeric ? Number(a) === Number(b) : a === b;
    case 'not_equals':
      return !compare(left, 'equals', right);
    case 'contains':
      return b !== '' && a.includes(b);
    case 'not_contains':
      return b === '' || !a.includes(b);
    case 'is_empty':
      return a === '' || a === '[]';
    case 'is_not_empty':
      return !(a === '' || a === '[]');
    default:
      throw new Failure('This comparison does not exist.');
  }
}

/** Checks what was typed against the fields of the Start step, like RunStarter.php. */
export function readInput(graph: Graph, input: Record<string, unknown>): { clean: Record<string, unknown>; errors: Record<string, string[]> } {
  const clean: Record<string, unknown> = {};
  const errors: Record<string, string[]> = {};
  for (const field of graph.nodes.find((n) => n.type === 'start')?.config.fields ?? []) {
    const raw = input[field.name];
    if (raw === undefined || raw === null || raw === '') {
      if (field.required) errors[`input.${field.name}`] = [`Fill in ${field.name}.`];
      clean[field.name] = null;
      continue;
    }
    if (field.type === 'number') {
      clean[field.name] = Number(raw);
      if (Number.isNaN(clean[field.name])) errors[`input.${field.name}`] = [`${field.name} should be a number.`];
    } else if (field.type === 'boolean') {
      clean[field.name] = [true, 'true', '1', 'yes', 'on'].includes(raw as string);
    } else clean[field.name] = toText(raw);
  }
  return { clean, errors };
}

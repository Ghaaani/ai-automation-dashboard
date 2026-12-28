import type { Graph, GraphNode, Issue, Row } from '@/api/types';
import { ancestors, into, order, outOf } from './graph';
import { labelOf, OPERATORS, outputsOf } from './steps';
import { placesIn } from './template';

/**
 * The same checks as backend/app/Workflows/GraphValidator.php, so mistakes show while drawing.
 * The server checks again before every run, and its answer is the one that counts.
 * Both are tested against contract/graphs.json.
 */
export interface Owned {
  prompts: Record<string, number[]>;
  connections: number[];
}

const MAX_NODES = 40;
const MAX_EDGES = 80;
const MAX_WAIT = 120;

export function validate(graph: Graph, owned: Owned): Issue[] {
  const issues: Issue[] = [];
  const add = (level: Issue['level']) => (code: string, message: string, node: string | null = null) => void issues.push({ level, code, node, message });
  const error = add('error');
  const warning = add('warning');
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const name = (id: string) => `“${nodes.has(id) ? labelOf(nodes.get(id)!) : id}”`;

  // Shape
  if (graph.nodes.length > MAX_NODES || graph.edges.length > MAX_EDGES) error('too_big', `A workflow can have ${MAX_NODES} steps and ${MAX_EDGES} lines at most.`);
  if (nodes.size !== graph.nodes.length) error('same_id', 'Two steps have the same id.');
  const starts = graph.nodes.filter((n) => n.type === 'start');
  if (starts.length === 0) error('no_start', 'Add a Start step. A run begins there.');
  else if (starts.length > 1) error('many_starts', `Keep one Start step. This workflow has ${starts.length}.`, starts.at(-1)!.id);
  if (graph.nodes.length === starts.length) error('only_start', 'Add at least one step after Start.');
  else if (!graph.nodes.some((n) => n.type === 'result')) warning('no_result', 'There is no Result step, so the run will not give anything back.');

  // Lines
  const seen = new Set<string>();
  for (const edge of graph.edges) {
    const source = nodes.get(edge.source);
    const target = nodes.get(edge.target);
    if (!source || !target) {
      error('loose_line', 'A line leads to a step that no longer exists.');
      continue;
    }
    const key = `${edge.source}>${edge.target}>${edge.branch ?? ''}`;
    if (seen.has(key)) error('double_line', `Two lines go from ${name(edge.source)} to ${name(edge.target)}.`, edge.source);
    seen.add(key);
    if (target.type === 'start') error('into_start', 'Nothing can lead into Start.', edge.target);
    if (source.type === 'result') error('after_result', 'Result is the end of a path, so no line can leave it.', edge.source);
    if ((source.type === 'condition') !== (edge.branch === 'yes' || edge.branch === 'no')) error('wrong_branch', `A line from ${name(edge.source)} is not on a valid exit.`, edge.source);
  }
  for (const node of graph.nodes) {
    if (node.type !== 'start' && into(graph, node.id).length === 0) error('not_connected', `${name(node.id)} is not connected, so it would never run.`, node.id);
    if (node.type === 'condition') {
      const branches = new Set(outOf(graph, node.id).map((e) => e.branch));
      if (branches.size === 0) error('no_branch', `${name(node.id)} leads nowhere. Connect Yes, No or both.`, node.id);
      else if (branches.size === 1) warning('one_branch', `Nothing happens when ${name(node.id)} answers ${branches.has('yes') ? 'No' : 'Yes'}.`, node.id);
    }
  }

  // Loops
  const reached = new Set(order(graph));
  const looped = graph.nodes.filter((n) => !reached.has(n.id));
  if (looped.length) error('loop', `The lines go round in a loop, so the run would never end. Look at ${looped.map((n) => name(n.id)).join(', ')}.`, looped[0]!.id);

  // Steps
  for (const node of graph.nodes) {
    checkStep(node, owned, (code, message) => error(code, message, node.id));

    const before = looped.length ? new Set(nodes.keys()) : ancestors(graph, node.id);
    for (const place of placesOf(node.config)) {
      const [first, field] = place.split('.') as [string, string | undefined];
      if (!nodes.has(first)) error('unknown_place', `${name(node.id)} uses {{${place}}}, but there is no step called ${first}.`, node.id);
      else if (!before.has(first)) error('later_place', `${name(node.id)} uses {{${place}}}, but ${name(first)} does not come before it.`, node.id);
      else if (field && !outputsOf(nodes.get(first)!).includes(field)) error('unknown_field', `${name(node.id)} uses {{${place}}}, but ${name(first)} has no field called ${field}.`, node.id);
    }
  }
  return issues;
}

export const blocks = (issues: Issue[]) => issues.some((i) => i.level === 'error');

function placesOf(value: unknown): string[] {
  const found = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === 'string') placesIn(v).forEach((p) => found.add(p));
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(value);
  return [...found];
}

function checkStep(node: GraphNode, owned: Owned, error: (code: string, message: string) => void): void {
  const c = node.config;
  const label = `“${labelOf(node)}”`;
  const filled = (key: string) => String(c[key] ?? '').trim() !== '';
  const fields = c.fields ?? [];

  switch (node.type) {
    case 'start':
      checkNames(fields, label, error);
      break;

    case 'ai':
      if (c.prompt_id) {
        const versions = owned.prompts[String(c.prompt_id)];
        if (!versions) error('no_prompt', `${label} uses a prompt that is gone or has no published version.`);
        else if (c.prompt_version && !versions.includes(Number(c.prompt_version))) error('no_prompt_version', `${label} uses a prompt version that does not exist.`);
      } else if (!filled('prompt')) error('no_question', `Write what ${label} should ask, or choose a prompt from the library.`);
      if (c.answer === 'fields') {
        if (fields.length === 0) error('no_fields', `${label} should answer with fields, but none are named.`);
        checkNames(fields, label, error);
        for (const f of fields) {
          if (f.type === 'choice' && (f.options ?? []).filter((o) => String(o ?? '').trim()).length < 2) error('few_options', `Give “${f.name}” at least two choices.`);
          if (!['text', 'number', 'boolean', 'choice'].includes(f.type ?? 'text')) error('bad_type', `“${f.name}” has a type that does not exist.`);
        }
      }
      break;

    case 'condition': {
      const operator = String(c.operator ?? '');
      if (!filled('left')) error('no_left', `Choose what ${label} should look at.`);
      if (!Object.hasOwn(OPERATORS, operator)) error('no_operator', `Choose how ${label} should compare.`);
      else if (!['is_empty', 'is_not_empty'].includes(operator) && !filled('right')) error('no_right', `${label} has nothing to compare with.`);
      break;
    }

    case 'http': {
      const url = String(c.url ?? '').trim();
      if (!/^https?:\/\/[^\s/]+/i.test(url)) error('no_url', `${label} needs a full web address that starts with https://.`);
      else if (/^https?:\/\/[^/?#]*\{\{/i.test(url)) error('open_host', `The site ${label} calls must be fixed. Use {{…}} only after the first slash.`);
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(String(c.method ?? 'GET'))) error('no_method', `${label} uses a method that does not exist.`);
      break;
    }

    case 'n8n':
      if (!owned.connections.includes(Number(c.connection_id ?? 0))) error('no_connection', `Choose an n8n connection for ${label}. You can add one in Settings.`);
      break;

    case 'text':
      if (!filled('text')) error('no_text', `${label} is empty.`);
      break;

    case 'wait': {
      const seconds = Number(c.seconds);
      if (!filled('seconds') || !(seconds >= 1 && seconds <= MAX_WAIT)) error('bad_wait', `${label} can wait from 1 to ${MAX_WAIT} seconds.`);
      break;
    }

    case 'notify':
      if (!filled('title')) error('no_title', `Write a title for ${label}.`);
      break;

    case 'result':
      if (fields.length === 0) error('empty_result', `Name at least one thing that ${label} gives back.`);
      checkNames(fields, label, error);
      break;
  }
}

function checkNames(fields: Row[], label: string, error: (code: string, message: string) => void): void {
  const names = fields.map((f) => f.name ?? '');
  const bad = names.find((n) => !/^[a-zA-Z_][a-zA-Z0-9_]{0,39}$/.test(n));
  if (bad !== undefined) error('bad_name', bad === '' ? `A field of ${label} has no name.` : `“${bad}” in ${label} is not a usable name. Use letters, numbers and _, and start with a letter.`);
  else if (new Set(names).size !== names.length) error('same_name', `Two fields of ${label} have the same name.`);
}

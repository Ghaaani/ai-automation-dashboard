import { describe, expect, it } from 'vitest';
import type { Graph } from '@/api/types';
import graphs from '../../../contract/graphs.json';
import runs from '../../../contract/runs.json';
import starters from '../../../contract/starters.json';
import { validate } from '@/workflow/validate';
import { advance, makeRun, readInput, type World } from './engine';

/** The server runs the same cases in backend/tests/Feature/WorkflowContractTest.php. */
describe('the checker finds exactly these problems', () => {
  it.each(graphs.cases.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const found = validate(c.graph as unknown as Graph, graphs.owned);
    expect([...new Set(found.map((i) => i.code))].sort()).toEqual([...c.codes].sort());
  });
});

describe('a run ends like this', () => {
  it.each(runs.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const queue: (() => void)[] = [];
    const none = () => { throw new Error('not in these cases'); };
    const world: World = { now: () => 0, pause: () => 0, later: (action) => queue.push(action), call: none, n8n: none, prompt: none, used() {}, notify() {}, finished() {}, changed() {}, defaultModel: () => 'x' };
    const graph = c.graph as unknown as Graph;
    const run = makeRun({ id: 'r', workflow: { id: 1, name: 'x', revision: 1 }, trigger: 'manual', retry_of: null, revision: 1, input: readInput(graph, c.input).clean }, graph, 0);
    advance(run, world);
    while (queue.length) queue.shift()!();

    expect(run.status).toBe(c.status);
    expect(Object.fromEntries(run.steps.map((s) => [s.node_id, s.status]))).toEqual(c.steps);
    expect(run.output).toEqual(c.output);
  });
});

it('every starter is ready to run', () => {
  for (const starter of starters) {
    const graph = structuredClone(starter.graph) as unknown as Graph;
    for (const node of graph.nodes) if (node.type === 'n8n') node.config.connection_id = 3;
    expect(validate(graph, { prompts: {}, connections: [3] })).toEqual([]);
  }
});

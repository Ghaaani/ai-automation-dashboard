import type { Graph } from '@/api/types';

export const into = (graph: Graph, id: string) => graph.edges.filter((e) => e.target === id);
export const outOf = (graph: Graph, id: string) => graph.edges.filter((e) => e.source === id);

/** Every step that comes before this one, however far back. */
export function ancestors(graph: Graph, id: string): Set<string> {
  const seen = new Set<string>();
  const todo = [id];
  while (todo.length) {
    for (const edge of into(graph, todo.pop()!)) {
      if (!seen.has(edge.source)) {
        seen.add(edge.source);
        todo.push(edge.source);
      }
    }
  }
  return seen;
}

/** An order in which every step comes after the steps it depends on. Steps in a loop are missing from it. */
export function order(graph: Graph): string[] {
  const ids = new Set(graph.nodes.map((n) => n.id));
  const waiting = new Map(graph.nodes.map((n) => [n.id, 0]));
  for (const e of graph.edges) if (ids.has(e.source) && ids.has(e.target)) waiting.set(e.target, waiting.get(e.target)! + 1);

  const ready = graph.nodes.filter((n) => waiting.get(n.id) === 0).map((n) => n.id);
  const result: string[] = [];
  while (ready.length) {
    const id = ready.shift()!;
    result.push(id);
    for (const e of outOf(graph, id)) {
      if (!waiting.has(e.target)) continue;
      const left = waiting.get(e.target)! - 1;
      waiting.set(e.target, left);
      if (left === 0) ready.push(e.target);
    }
  }
  return result;
}

/** Would a new line from source to target close a loop? */
export const closesLoop = (graph: Graph, source: string, target: string): boolean => source === target || ancestors(graph, source).has(target);

export const GRID = 24;
const COLUMN = 13 * GRID;
const LINE = 6 * GRID;

/** Puts every step in a column after the steps it depends on, and keeps the present order from top to bottom. */
export function tidy(graph: Graph): Graph {
  const depth = new Map<string, number>();
  for (const id of order(graph)) depth.set(id, Math.max(0, ...into(graph, id).map((e) => (depth.get(e.source) ?? 0) + 1)));

  const columns = new Map<number, typeof graph.nodes>();
  for (const node of graph.nodes) {
    const d = depth.get(node.id) ?? 0;
    columns.set(d, [...(columns.get(d) ?? []), node]);
  }

  const place = new Map<string, { x: number; y: number }>();
  for (const [d, nodes] of columns) {
    const sorted = [...nodes].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
    sorted.forEach((node, i) => place.set(node.id, { x: d * COLUMN, y: Math.round(((i - (sorted.length - 1) / 2) * LINE) / GRID) * GRID }));
  }
  return { ...graph, nodes: graph.nodes.map((n) => ({ ...n, position: place.get(n.id)! })) };
}

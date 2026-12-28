import type { Connection, OnEdgesChange, OnNodesChange } from '@xyflow/react';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { Branch, Graph, GraphNode, StepConfig, StepType } from '@/api/types';
import { closesLoop, GRID, outOf, tidy } from '@/workflow/graph';
import { cleanGraph, stepInfo } from '@/workflow/steps';
import { toEdge, type StepNode, type TrackEdge } from './canvas';

const toNode = (step: GraphNode, old?: StepNode): StepNode => ({ ...old, id: step.id, type: 'step', position: step.position, data: { step } });
const toGraph = (nodes: StepNode[], edges: TrackEdge[]): Graph => ({
  nodes: nodes.map((n) => ({ ...n.data.step, position: { x: Math.round(n.position.x), y: Math.round(n.position.y) } })),
  edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, branch: e.data?.branch ?? null })),
});
export const same = (a: Graph, b: Graph) => JSON.stringify(a) === JSON.stringify(b);

let line = 0;
const lineId = () => `l${Date.now().toString(36)}${(line++).toString(36)}`;

/** The workflow while somebody draws it: steps, lines, selection, undo and redo. */
export function useDrawing(initial: Graph) {
  const [nodes, setNodes] = useState<StepNode[]>(() => cleanGraph(initial).nodes.map((n) => toNode(n)));
  const [edges, setEdges] = useState<TrackEdge[]>(() => cleanGraph(initial).edges.map((e) => toEdge(e)));
  const [past, setPast] = useState<Graph[]>([]);
  const [future, setFuture] = useState<Graph[]>([]);
  const graph = useMemo(() => toGraph(nodes, edges), [nodes, edges]);
  const latest = useRef(graph);
  latest.current = graph;
  const lastTag = useRef({ tag: '', at: 0 });

  /** Remembers the present drawing. Typing in one box counts as one change, not one per letter. */
  const remember = useCallback((tag = '') => {
    const now = Date.now();
    const again = tag !== '' && lastTag.current.tag === tag && now - lastTag.current.at < 2000;
    lastTag.current = { tag, at: now };
    if (again) return;
    setPast((all) => [...all.slice(-59), latest.current]);
    setFuture([]);
  }, []);

  const show = useCallback((next: Graph, select?: string) => {
    setNodes((old) => next.nodes.map((n) => ({ ...toNode(n, old.find((o) => o.id === n.id)), selected: select === undefined ? old.find((o) => o.id === n.id)?.selected : n.id === select })));
    setEdges(next.edges.map((e) => toEdge(e)));
  }, []);

  const change = useCallback((next: Graph, select?: string, tag?: string) => {
    remember(tag);
    show(next, select);
  }, [remember, show]);

  const undo = useCallback(() => {
    const last = past.at(-1);
    if (!last) return;
    setFuture((all) => [latest.current, ...all]);
    setPast(past.slice(0, -1));
    lastTag.current.tag = '';
    show(last);
  }, [past, show]);

  const redo = useCallback(() => {
    const next = future[0];
    if (!next) return;
    setPast((all) => [...all, latest.current]);
    setFuture(future.slice(1));
    lastTag.current.tag = '';
    show(next);
  }, [future, show]);

  const newId = useCallback((type: StepType) => {
    const used = new Set(latest.current.nodes.map((n) => n.id));
    const { prefix } = stepInfo(type);
    if ((type === 'start' || type === 'result') && !used.has(prefix)) return prefix;
    for (let i = 1; ; i++) if (!used.has(`${prefix}_${i}`)) return `${prefix}_${i}`;
  }, []);

  /**
   * Adds a step at a place, in the middle of a line, or behind a step.
   * Behind a step it is connected at once, which is what people want nearly every time.
   */
  const add = useCallback((type: StepType, where: { at?: { x: number; y: number }; edge?: string; after?: string } = {}): string => {
    const g = latest.current;
    const id = newId(type);
    const step: GraphNode = { id, type, label: '', position: { x: 0, y: 0 }, config: structuredClone(stepInfo(type).config()) };
    let next = { nodes: [...g.nodes, step], edges: g.edges };

    const old = where.edge ? g.edges.find((e) => e.id === where.edge) : undefined;
    if (old && type !== 'start' && type !== 'result') {
      const exit: Branch = type === 'condition' ? 'yes' : null;
      next.edges = [...g.edges.filter((e) => e !== old), { id: lineId(), source: old.source, target: id, branch: old.branch }, { id: lineId(), source: id, target: old.target, branch: exit }];
      next = tidy(next);
    } else if (where.at) {
      step.position = { x: Math.round(where.at.x / GRID) * GRID, y: Math.round(where.at.y / GRID) * GRID };
    } else {
      const before = g.nodes.find((n) => n.id === where.after) ?? freeEnd(g);
      if (before) {
        const exits = outOf(g, before.id);
        const branch: Branch = before.type === 'condition' ? (exits.some((e) => e.branch === 'yes') ? 'no' : 'yes') : null;
        step.position = freeSpot(g, { x: before.position.x + 13 * GRID, y: before.position.y + (branch === 'no' ? 5 * GRID : branch === 'yes' ? -5 * GRID : 0) });
        if (type !== 'start' && before.type !== 'result' && !(before.type === 'condition' && exits.some((e) => e.branch === branch))) next.edges = [...g.edges, { id: lineId(), source: before.id, target: id, branch }];
      }
    }
    change(next, id);
    return id;
  }, [change, newId]);

  const connect = useCallback((c: Pick<Connection, 'source' | 'target' | 'sourceHandle'>) => {
    const g = latest.current;
    const branch = (c.sourceHandle as Branch) || null;
    if (g.edges.some((e) => e.source === c.source && e.target === c.target && e.branch === branch)) return;
    change({ ...g, edges: [...g.edges, { id: lineId(), source: c.source, target: c.target, branch }] });
  }, [change]);

  const canConnect = useCallback((c: { source: string; target: string }) => {
    const g = latest.current;
    const target = g.nodes.find((n) => n.id === c.target);
    return target !== undefined && target.type !== 'start' && !closesLoop(g, c.source, c.target);
  }, []);

  const removeSteps = useCallback((ids: string[]) => {
    const g = latest.current;
    change({ nodes: g.nodes.filter((n) => !ids.includes(n.id)), edges: g.edges.filter((e) => !ids.includes(e.source) && !ids.includes(e.target)) });
  }, [change]);

  const removeLine = useCallback((id: string) => change({ ...latest.current, edges: latest.current.edges.filter((e) => e.id !== id) }), [change]);

  const edit = useCallback((id: string, patch: { label?: string; config?: Partial<StepConfig> }, tag = '') => {
    const g = latest.current;
    change({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, label: patch.label ?? n.label, config: { ...n.config, ...patch.config } } : n)) }, undefined, tag && `${id}.${tag}`);
  }, [change]);

  const duplicate = useCallback((id: string) => {
    const g = latest.current;
    const old = g.nodes.find((n) => n.id === id);
    if (!old || old.type === 'start') return;
    const copy = { ...structuredClone(old), id: newId(old.type), position: freeSpot(g, { x: old.position.x, y: old.position.y + 5 * GRID }) };
    change({ ...g, nodes: [...g.nodes, copy] }, copy.id);
  }, [change, newId]);

  const select = useCallback((id: string | null) => {
    setNodes((all) => all.map((n) => ({ ...n, selected: n.id === id })));
    setEdges((all) => all.map((e) => ({ ...e, selected: false })));
  }, []);

  return {
    nodes, edges, graph, add, connect, canConnect, removeSteps, removeLine, edit, duplicate, select, undo, redo, remember,
    tidy: useCallback(() => change(tidy(latest.current)), [change]),
    replace: useCallback((next: Graph) => { setPast([]); setFuture([]); show(cleanGraph(next)); }, [show]),
    canUndo: past.length > 0, canRedo: future.length > 0,
    onNodesChange: useCallback<OnNodesChange<StepNode>>((changes) => setNodes((all) => changes.applyTo(all)), []),
    onEdgesChange: useCallback<OnEdgesChange<TrackEdge>>((changes) => setEdges((all) => changes.applyTo(all)), []),
  };
}

export type Drawing = ReturnType<typeof useDrawing>;

/** The step furthest to the right that leads nowhere yet. */
function freeEnd(g: Graph): GraphNode | undefined {
  const open = g.nodes.filter((n) => n.type !== 'result' && outOf(g, n.id).length < (n.type === 'condition' ? 2 : 1));
  return (open.length ? open : g.nodes).toSorted((a, b) => b.position.x - a.position.x)[0];
}

function freeSpot(g: Graph, at: { x: number; y: number }): { x: number; y: number } {
  const spot = { ...at };
  while (g.nodes.some((n) => Math.abs(n.position.x - spot.x) < 220 && Math.abs(n.position.y - spot.y) < 96)) spot.y += 5 * GRID;
  return spot;
}

import { Background, BackgroundVariant, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '@/api/client';
import { saveWorkflow, useConnections, useWorkflow, type FullWorkflow } from '@/api/queries';
import type { Page, Prompt, StepType, Workflow } from '@/api/types';
import { Dialog, IconButton, Loading, Problem } from '@/ui';
import { cx, plural } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { useToast } from '@/ui/toast';
import { GRID } from '@/workflow/graph';
import { STEPS } from '@/workflow/steps';
import { blocks, validate, type Owned } from '@/workflow/validate';
import { edgeTypes, firstView, LineActions, NODE_ORIGIN, nodeTypes, type StepNode, type TrackEdge } from './canvas';
import { Inspector } from './Inspector';
import { RunDialog } from './RunDialog';
import { same, useDrawing } from './useDrawing';
import { WorkflowTabs } from './WorkflowTabs';

export function BuilderPage() {
  const id = Number(useParams().id);
  const workflow = useWorkflow(id);
  const [first, setFirst] = useState<Workflow | null>(null);

  // The drawing starts from the first answer. Later refreshes must not wipe what somebody is drawing.
  useEffect(() => { if (workflow.data && first?.id !== id) setFirst(workflow.data.data); }, [workflow.data, first, id]);

  if (workflow.error) return <div className="p-6"><Problem error={workflow.error} retry={() => workflow.refetch()} /></div>;
  if (!first || first.id !== id) return <div className="tiles h-full p-6"><Loading rows={2} className="max-w-md" /></div>;
  return <ReactFlowProvider key={id}><Builder first={first} /></ReactFlowProvider>;
}

/** What the checker needs to know about the user's own prompts and connections. */
function useOwned(): Owned | null {
  const connections = useConnections();
  const prompts = useQuery({ queryKey: ['prompts', 'versions'], queryFn: async () => {
    const all: Prompt[] = [];
    for (let page = 1, last = 1; page <= last; page++) {
      const answer = await api<Page<Prompt>>('GET', `/prompts?published=1&page=${page}`);
      all.push(...answer.data);
      last = answer.meta.last_page;
    }
    return all;
  } });
  return useMemo(() => connections.data && prompts.data ? {
    connections: connections.data.map((c) => c.id),
    prompts: Object.fromEntries(prompts.data.map((p) => [p.id, Array.from({ length: p.latest_version }, (_, i) => i + 1)])),
  } : null, [connections.data, prompts.data]);
}

function Builder({ first }: { first: Workflow }) {
  const drawing = useDrawing(first.graph);
  const { graph, select } = drawing;
  const flow = useReactFlow<StepNode, TrackEdge>();
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [name, setName] = useState(first.name);
  const [saved, setSaved] = useState({ name: first.name, graph, revision: first.revision });
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [running, setRunning] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [insertInto, setInsertInto] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const dirty = name !== saved.name || !same(graph, saved.graph);

  // Checking every letter would be wasteful, so the check runs when the browser has a moment.
  const owned = useOwned();
  const calm = useDeferredValue(graph);
  const issues = useMemo(() => (owned ? validate(calm, owned) : []), [calm, owned]);
  const errors = issues.filter((i) => i.level === 'error');
  const problems = useMemo(() => new Map(issues.filter((i) => i.level === 'error' && i.node).map((i) => [i.node!, i.message])), [issues]);
  const nodes = useMemo(() => drawing.nodes.map((n) => (problems.has(n.id) || n.data.problem ? { ...n, data: { ...n.data, problem: problems.get(n.id) } } : n)), [drawing.nodes, problems]);

  const selected = drawing.nodes.filter((n) => n.selected);
  const current = selected.length === 1 ? graph.nodes.find((n) => n.id === selected[0]!.id) : undefined;

  const save = useCallback(async () => {
    if (!dirty) return;
    setSaving(true);
    try {
      const answer = await saveWorkflow(first.id, { name: name.trim() || 'Untitled', graph, revision: saved.revision });
      setSaved({ name, graph, revision: answer.data.revision });
      client.setQueryData<FullWorkflow>(['workflow', first.id], answer);
      for (const list of ['workflows', 'dashboard']) void client.invalidateQueries({ queryKey: [list] });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'changed_elsewhere') setConflict(true);
      else toast.fail(error);
      throw error;
    } finally {
      setSaving(false);
    }
  }, [client, dirty, first.id, graph, name, saved.revision, toast]);

  // Leaving with unsaved work asks first, inside the app and when the tab closes.
  const leaving = useRef(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !leaving.current && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select, dialog');
      const command = e.ctrlKey || e.metaKey;
      if (command && e.key.toLowerCase() === 's') { e.preventDefault(); void save().then(() => toast.say('Saved')).catch(() => {}); }
      else if (command && !typing && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) drawing.redo(); else drawing.undo(); }
      else if (command && !typing && e.key.toLowerCase() === 'y') { e.preventDefault(); drawing.redo(); }
      else if (!typing && (e.key === 'Delete' || e.key === 'Backspace')) {
        const steps = drawing.nodes.filter((n) => n.selected).map((n) => n.id);
        const line = drawing.edges.find((x) => x.selected);
        if (steps.length) drawing.removeSteps(steps);
        else if (line) drawing.removeLine(line.id);
      }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [drawing, save, toast]);

  const add = (type: StepType) => {
    const id = drawing.add(type, insertInto ? { edge: insertInto } : { after: current?.id });
    setInsertInto(null);
    // Give the canvas one frame to measure the new step, then bring it into view.
    setTimeout(() => {
      const node = flow.getNode(id);
      if (node) void flow.setCenter(node.position.x + 108, node.position.y + (window.innerWidth < 768 ? 120 : 0), { zoom: Math.max(0.8, flow.getZoom()), duration: 300 });
    }, 40);
  };

  const show = (id: string | null) => {
    setListOpen(false);
    if (!id) return;
    select(id);
    void flow.fitView({ nodes: [{ id }], maxZoom: 1.1, duration: 300, padding: '35%' });
  };

  const run = () => {
    if (blocks(issues)) setListOpen(true);
    else setRunning(true);
  };

  const lineActions = useMemo(() => ({ insert: (edge: string) => setInsertInto(edge), remove: drawing.removeLine }), [drawing.removeLine]);
  const [view] = useState(() => firstView(first.graph));
  const hasStart = graph.nodes.some((n) => n.type === 'start');

  return (
    <div className="grid h-full grid-rows-[auto_minmax(0,1fr)]">
      <header className="z-10 flex flex-wrap items-center gap-x-3 gap-y-1 border-b-2 border-track bg-sheet px-3 pt-1.5 md:px-5">
        <input aria-label="Name of the workflow" className="min-w-0 flex-1 basis-40 rounded-plate border-0 bg-transparent px-1 py-1 font-narrow text-[1.375rem] font-bold hover:bg-sheet-2 focus:bg-sheet-2" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        <div className="flex items-center gap-0.5">
          <IconButton icon="undo" label="Undo (Ctrl+Z)" disabled={!drawing.canUndo} onClick={drawing.undo} />
          <IconButton icon="redo" label="Redo (Ctrl+Y)" disabled={!drawing.canRedo} onClick={drawing.redo} />
          <IconButton icon="tidy" label="Tidy up the steps" onClick={() => { drawing.tidy(); setTimeout(() => void flow.fitView({ duration: 300, padding: '6%', maxZoom: 1.1 }), 40); }} />
        </div>
        <div className="ml-auto flex items-center gap-2 pb-1">
          <button type="button" className="btn" disabled={!dirty || saving} onClick={() => void save().then(() => toast.say('Saved')).catch(() => {})}>{saving ? 'Saving…' : dirty ? 'Save' : 'Saved'}</button>
          <button type="button" className="btn btn-press" onClick={run}><Icon name="runs" size={16} />Run</button>
        </div>
        <div className="flex w-full items-end justify-between">
          <WorkflowTabs id={first.id} />
          <div className="relative">
            <button type="button" className="btn btn-small btn-plain mb-1" aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)}>
              <span className="size-3.5 rounded-full border-2 border-track" style={{ background: errors.length ? 'var(--bad)' : 'var(--good)' }} />
              {errors.length ? `${plural(errors.length, 'thing')} to fix` : issues.length ? `Ready, ${plural(issues.length, 'note')}` : 'Ready to run'}
            </button>
            {listOpen && (
              <div className="rise absolute right-0 top-full z-20 w-80 max-w-[calc(100vw-1.5rem)] rounded-plate border-2 border-track bg-sheet p-2" role="region" aria-label="What to fix">
                {issues.length === 0 && <p className="p-2">Every step is connected and filled in.</p>}
                <ul className="grid max-h-80 gap-1 overflow-y-auto">
                  {issues.map((i) => <li key={i.code + i.node + i.message}><button type="button" disabled={!i.node} className={cx('w-full rounded-plate px-3 py-2 text-left font-medium', i.level === 'error' ? 'bg-bad-soft' : 'bg-wait-soft')} onClick={() => show(i.node)}>{i.message}</button></li>)}
                </ul>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="relative min-h-0">
        <LineActions value={lineActions}>
          <ReactFlow<StepNode, TrackEdge>
            className={cx('tiles !bg-none', connecting && 'is-connecting')}
            nodes={nodes} edges={drawing.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} nodeOrigin={NODE_ORIGIN}
            onNodesChange={drawing.onNodesChange} onEdgesChange={drawing.onEdgesChange}
            onNodeDragStart={() => drawing.remember()} onSelectionDragStart={() => drawing.remember()}
            onConnect={drawing.connect} isValidConnection={drawing.canConnect}
            onConnectStart={() => setConnecting(true)} onConnectEnd={() => setConnecting(false)} onClickConnectStart={() => setConnecting(true)} onClickConnectEnd={() => setConnecting(false)}
            connectionLineStyle={{ stroke: 'var(--track)', strokeWidth: 10 }} connectionRadius={36}
            snapToGrid snapGrid={[GRID, GRID]} deleteKeyCode={null} minZoom={0.25} maxZoom={1.6}
            fitView fitViewOptions={view}
            onDragOver={(e) => { if (e.dataTransfer.types.includes('application/step')) e.preventDefault(); }}
            onDrop={(e) => {
              const type = e.dataTransfer.getData('application/step') as StepType;
              if (!type) return;
              e.preventDefault();
              const at = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
              drawing.add(type, { at: { x: at.x - 108, y: at.y } });
            }}
          >
            <Tiles />
          </ReactFlow>
        </LineActions>

        <div className="absolute left-3 top-3 z-10 flex rounded-plate border-2 border-track bg-sheet">
          <IconButton icon="minus" small label="Zoom out" onClick={() => void flow.zoomOut({ duration: 150 })} />
          <IconButton icon="plus" small label="Zoom in" onClick={() => void flow.zoomIn({ duration: 150 })} />
          <IconButton icon="fit" small label="Show everything" onClick={() => void flow.fitView({ duration: 300, padding: '6%', maxZoom: 1.1 })} />
        </div>

        {current && (
          <div className="absolute inset-x-0 bottom-0 z-20 grid max-h-[62%] md:inset-x-auto md:bottom-auto md:right-3 md:top-3 md:max-h-[calc(100%-7.25rem)] md:w-84">
            <Inspector node={current} drawing={drawing} issues={issues.filter((i) => i.node === current.id)} onClose={() => select(null)} />
          </div>
        )}

        {/* The desk: one key for every kind of step. */}
        <div className={cx('absolute inset-x-0 bottom-0 z-10 border-t-2 border-track bg-sheet md:inset-x-3 md:bottom-3 md:mx-auto md:w-fit md:max-w-[calc(100%-1.5rem)] md:rounded-plate md:border-2', current && 'max-md:hidden')}>
          {insertInto && <p className="flex items-center justify-between bg-press px-3 py-1 font-semibold text-press-ink">Which step goes in this line?<button type="button" className="underline" onClick={() => setInsertInto(null)}>Cancel</button></p>}
          <ul className="flex overflow-x-auto" aria-label="Add a step">
            {STEPS.filter((s) => s.type !== 'start' || !hasStart).filter((s) => !insertInto || (s.type !== 'start' && s.type !== 'result')).map((s) => (
              <li key={s.type} className="shrink-0 border-r border-line last:border-0">
                <button type="button" draggable title={s.hint} className="grid h-19 w-24 cursor-grab content-center justify-items-center gap-1.5 px-1 text-center font-narrow text-[0.9375rem] font-semibold leading-[1.05] hover:bg-sheet-2 active:cursor-grabbing"
                  onDragStart={(e) => { e.dataTransfer.setData('application/step', s.type); e.dataTransfer.effectAllowed = 'copy'; }} onClick={() => add(s.type)}>
                  <span className="grid size-8 place-items-center rounded-[3px] bg-track text-[#f4f6f0]"><Icon name={s.type} size={18} /></span>
                  {s.name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <RunDialog open={running} onClose={() => setRunning(false)} id={first.id} graph={graph} before={async () => { await save(); leaving.current = true; }} />

      <Dialog open={blocker.state === 'blocked'} onClose={() => blocker.reset?.()} title="Save before you go?">
        <p>Your last changes to “{name}” are not saved yet.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-bad" onClick={() => blocker.proceed?.()}>Leave without saving</button>
          <button type="button" className="btn btn-press" onClick={() => void save().then(() => blocker.proceed?.()).catch(() => blocker.reset?.())}>Save and go</button>
        </div>
      </Dialog>

      <Dialog open={conflict} onClose={() => setConflict(false)} title="Changed somewhere else">
        <p>This workflow was saved in another tab or on another device after you opened it here. Nothing of yours is lost yet.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn" onClick={async () => {
            try {
              const { data } = await client.fetchQuery<FullWorkflow>({ queryKey: ['workflow', first.id], staleTime: 0 });
              drawing.replace(data.graph);
              setName(data.name);
              setSaved({ name: data.name, graph: data.graph, revision: data.revision });
              setConflict(false);
            } catch (error) { toast.fail(error); }
          }}>Load the newer one</button>
          <button type="button" className="btn btn-press" onClick={async () => {
            try {
              const copy = await api<FullWorkflow>('POST', '/workflows', { name: `${name} (mine)`.slice(0, 120), graph });
              leaving.current = true;
              void client.invalidateQueries({ queryKey: ['workflows'] });
              await navigate(`/workflows/${copy.data.id}`);
            } catch (error) { toast.fail(error); }
          }}>Keep mine as a copy</button>
        </div>
      </Dialog>
    </div>
  );
}

/** The joints between the panel tiles. They move and grow with the drawing. */
export function Tiles() {
  return <Background variant={BackgroundVariant.Lines} gap={GRID} lineWidth={1} color="var(--panel-joint)" bgColor="var(--panel)" />;
}

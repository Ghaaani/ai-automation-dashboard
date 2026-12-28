import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ReactFlow, ReactFlowProvider } from '@xyflow/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { newKey } from '@/api/client';
import { cancelRun, isOver, retryRun, useRun } from '@/api/queries';
import type { Run, RunEvent, RunStep } from '@/api/types';
import { edgeTypes, firstView, NODE_ORIGIN, nodeTypes, toEdge, type StepNode, type TrackEdge } from '@/features/workflows/canvas';
import { Tiles } from '@/features/workflows/BuilderPage';
import { IconButton, Loading, Problem, Status } from '@/ui';
import { clockMs, cx, dateTime, duration, money, number, TRIGGER } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { useToast } from '@/ui/toast';
import { cleanGraph } from '@/workflow/steps';
import { TrainGraph } from './TrainGraph';

const LISTS = ['runs', 'dashboard', 'workflows', 'notices', 'usage', 'ai-key'];

export function RunPage() {
  const id = useParams().id!;
  const run = useRun(id);
  if (run.error && !run.data) return <div className="p-6"><Problem error={run.error} retry={() => run.refetch()} /></div>;
  if (!run.data) return <div className="tiles h-full p-6"><Loading rows={2} className="max-w-md" /></div>;
  return <Watch key={id} run={run.data} lost={run.error} />;
}

function Watch({ run, lost }: { run: Run; lost: unknown }) {
  const client = useQueryClient();
  const over = isOver(run.status);
  const [picked, setPicked] = useState<string | null>(null);
  const steps = run.steps ?? [];
  // Until somebody chooses a step, show the one that matters now.
  const automatic = run.error_node ?? steps.find((s) => ['running', 'waiting'].includes(s.status))?.node_id ?? steps.findLast((s) => s.status === 'succeeded')?.node_id ?? steps[0]?.node_id ?? null;
  const selected = picked ?? automatic;
  const step = steps.find((s) => s.node_id === selected);

  // The lists on the other pages change once, when the run ends.
  const wasOver = useRef(over);
  useEffect(() => {
    if (over && !wasOver.current) for (const list of LISTS) void client.invalidateQueries({ queryKey: [list] });
    wasOver.current = over;
  }, [over, client]);

  return (
    <div className="h-full overflow-y-auto">
      <RunHead run={run} />
      {Boolean(lost) && !over && <p className="bg-wait-soft px-5 py-2 font-medium">The server does not answer at the moment. The run goes on there, and this page keeps asking.</p>}
      <Late run={run} />
      <div className="h-[46dvh] min-h-72 border-b-2 border-track md:h-[50dvh]">
        <ReactFlowProvider><Board run={run} selected={selected} onSelect={setPicked} /></ReactFlowProvider>
      </div>
      <div className="grid gap-x-8 gap-y-8 px-4 pb-24 pt-6 md:px-8 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 content-start gap-8">
          <section aria-labelledby="time"><h2 id="time" className="mb-3">Step by step in time</h2><div className="sheet px-2 py-3 md:px-3"><TrainGraph run={run} selected={selected} onSelect={setPicked} /></div></section>
          <Log events={run.events ?? []} selected={picked} clear={() => setPicked(null)} live={!over} />
        </div>
        <div className="grid min-w-0 content-start gap-8">
          {step && <StepPanel step={step} />}
          <section aria-labelledby="facts">
            <h2 id="facts" className="mb-3">This run</h2>
            <dl className="sheet grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 p-4">
              <dt className="text-ink-2">Started</dt><dd>{dateTime(run.created_at)}, {TRIGGER[run.trigger].toLowerCase()}</dd>
              {run.retry_of && <><dt className="text-ink-2">Follows</dt><dd><Link to={`/runs/${run.retry_of}`}>the run before it</Link></dd></>}
              <dt className="text-ink-2">Workflow</dt><dd>Version {run.revision}{run.workflow.revision !== run.revision && ', changed since'}</dd>
              {run.usage && run.usage.tokens > 0 && <><dt className="text-ink-2">AI</dt><dd>{number(run.usage.tokens)} tokens, {run.usage.demo ? 'demo answers, free' : money(run.usage.cost_micros)}</dd></>}
              {run.output && Object.keys(run.output).length > 0 && <><dt className="text-ink-2">Result</dt><dd className="min-w-0"><Values data={run.output} /></dd></>}
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}

function RunHead({ run }: { run: Run }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const toast = useToast();
  const over = isOver(run.status);
  const broken = ['failed', 'cancelled', 'timed_out'].includes(run.status);

  const stop = useMutation({ mutationFn: () => cancelRun(run.id), onSuccess: (r) => client.setQueryData(['run', run.id], r), onError: (e) => { toast.fail(e); void client.invalidateQueries({ queryKey: ['run', run.id] }); } });
  const again = useMutation({
    mutationFn: (from: 'failed' | 'start') => retryRun(run.id, from, newKey()),
    onSuccess: (r) => {
      client.setQueryData(['run', r.id], r);
      for (const list of LISTS) void client.invalidateQueries({ queryKey: [list] });
      void navigate(`/runs/${r.id}`);
    },
    onError: toast.fail,
  });

  return (
    <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b-2 border-track bg-sheet px-4 py-2.5 md:px-8">
      <div className="min-w-0">
        <h1 className="truncate text-[1.5rem]"><Link to={`/workflows/${run.workflow.id}`} className="no-underline hover:underline">{run.workflow.name}</Link></h1>
        <p className="flex flex-wrap items-center gap-x-3" aria-live="polite">
          <Status status={run.status} />
          {over && <span className="tabular-nums text-ink-2">{duration(run.duration_ms)}</span>}
          {run.error && run.status !== 'cancelled' && <span className="min-w-0 font-medium">{run.error}</span>}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {!over && <button type="button" className="btn btn-bad" disabled={stop.isPending} title="Steps that already happened cannot be taken back" onClick={() => stop.mutate()}><Icon name="stop" size={16} />Stop</button>}
        {over && <Link to={`/workflows/${run.workflow.id}`} className="btn">Edit</Link>}
        {over && <button type="button" className={cx('btn', !broken && 'btn-press')} disabled={again.isPending} onClick={() => again.mutate('start')}><Icon name="retry" size={16} />Run again</button>}
        {broken && <button type="button" className="btn btn-press" disabled={again.isPending} title="Keeps every step that worked" onClick={() => again.mutate('failed')}><Icon name="runs" size={16} />Go on from here</button>}
      </div>
    </header>
  );
}

/** A run that nobody picks up usually means that the queue worker is not running. */
function Late({ run }: { run: Run }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (run.status !== 'queued') return setLate(false);
    const timer = setTimeout(() => setLate(true), Math.max(0, Date.parse(run.created_at) + 8000 - Date.now()));
    return () => clearTimeout(timer);
  }, [run.status, run.created_at]);
  return late ? <p role="status" className="bg-wait-soft px-5 py-2 font-medium">No worker has picked this up yet. On your own computer, check that <code>php artisan queue:work</code> is running.</p> : null;
}

function Board({ run, selected, onSelect }: { run: Run; selected: string | null; onSelect: (id: string) => void }) {
  const graph = useMemo(() => cleanGraph(run.graph!), [run.graph]);
  const [view] = useState(() => firstView(graph));
  const steps = useMemo(() => new Map((run.steps ?? []).map((s) => [s.node_id, s])), [run.steps]);
  const nodes = useMemo<StepNode[]>(() => graph.nodes.map((n) => ({ id: n.id, type: 'step', position: n.position, data: { step: n, run: steps.get(n.id) }, selected: n.id === selected, draggable: false, connectable: false })), [graph, steps, selected]);
  const edges = useMemo<TrackEdge[]>(() => graph.edges.map((e) => ({ ...toEdge(e, steps), selectable: false, focusable: false })), [graph, steps]);

  return (
    <ReactFlow<StepNode, TrackEdge>
      className="tiles !bg-none" nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} nodeOrigin={NODE_ORIGIN}
      onNodeClick={(_, n) => onSelect(n.id)} nodesConnectable={false} nodesDraggable={false} deleteKeyCode={null}
      minZoom={0.2} maxZoom={1.4} fitView fitViewOptions={view} zoomOnScroll={false} preventScrolling={false}
      aria-label="The workflow, with the state of every step"
    >
      <Tiles />
    </ReactFlow>
  );
}

function StepPanel({ step }: { step: RunStep }) {
  return (
    <section aria-label={`Step ${step.label}`}>
      <div className="mb-3 flex items-baseline justify-between gap-3"><h2 className="truncate">{step.label}</h2><Status status={step.status} /></div>
      <div className="sheet grid gap-4 p-4">
        {step.error && <p className={cx('rounded-plate px-3 py-2 font-medium', step.status === 'failed' ? 'bg-bad-soft' : 'bg-wait-soft')}>{step.error}</p>}
        {step.reused && <p className="hint">This step worked in the run before, so its answer was kept and it was not done again.</p>}
        {step.status === 'skipped' && <p>Its path was not taken in this run.</p>}
        {step.status === 'queued' && <p>It waits for a free worker.</p>}
        {step.status === 'running' && <p>It is at work now.</p>}
        {step.status === 'waiting' && !step.error && <p>It waits until its time is up.</p>}
        {step.status === 'pending' && <p>The run has not come here yet.</p>}
        {step.output && <div><h3 className="mb-1.5">Gave back</h3><Values data={step.output} /></div>}
        {step.input && Object.keys(step.input).length > 0 && <details><summary className="cursor-pointer font-semibold">What it worked with</summary><div className="mt-2"><Values data={step.input} /></div></details>}
      </div>
    </section>
  );
}

/** Values are always shown as text. Nothing that came from outside is ever treated as part of the page. */
function Values({ data }: { data: Record<string, unknown> }) {
  const entries = Object.entries(data).filter(([, v]) => v !== null && v !== '');
  if (!entries.length) return <p className="text-ink-2">Nothing.</p>;
  return (
    <dl className="grid gap-2">
      {entries.map(([name, value]) => (
        <div key={name}>
          <dt className="mono text-ink-2">{name}</dt>
          <dd className={cx('max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-plate bg-sheet-2 px-3 py-2', typeof value === 'object' && 'mono')}>{typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Log({ events, selected, clear, live }: { events: RunEvent[]; selected: string | null; clear: () => void; live: boolean }) {
  const box = useRef<HTMLOListElement>(null);
  const shown = selected ? events.filter((e) => e.node_id === selected) : events;
  useEffect(() => { if (live && box.current) box.current.scrollTop = box.current.scrollHeight; }, [events.length, live]);

  return (
    <section aria-labelledby="log">
      <div className="mb-3 flex min-h-8 items-center justify-between"><h2 id="log">Log</h2>{selected && <span className="tag pr-0">Only this step<IconButton icon="close" small label="Show the whole log" onClick={clear} /></span>}</div>
      <ol ref={box} className="sheet mono max-h-80 overflow-y-auto py-2 leading-relaxed" tabIndex={0} aria-label="Log lines">
        {shown.map((e) => (
          <li key={e.seq} className={cx('grid grid-cols-[auto_minmax(0,1fr)] gap-3 px-4 py-0.5', e.level === 'error' && 'bg-bad-soft', e.level === 'warning' && 'bg-wait-soft')}>
            <time className="text-ink-2" dateTime={e.at}>{clockMs(e.at)}</time><span className="break-words">{e.message}</span>
          </li>
        ))}
        {shown.length === 0 && <li className="px-4 text-ink-2">No lines for this step.</li>}
      </ol>
    </section>
  );
}

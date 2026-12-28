import { EdgeLabelRenderer, Handle, Position, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react';
import { createContext, memo, use } from 'react';
import type { Branch, Graph, GraphNode, RunStep, StepStatus } from '@/api/types';
import { IconButton, Lamp } from '@/ui';
import { cx, duration, STATUS } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { labelOf, summaryOf } from '@/workflow/steps';
import { lineState, trackPath } from '@/workflow/track';

export type StepNode = Node<{ step: GraphNode; problem?: string; run?: RunStep }, 'step'>;
export type TrackEdge = Edge<{ branch: Branch; from?: StepStatus; to?: StepStatus }, 'track'>;

/** What the small buttons on a selected line do. Null on the run page, where nothing can be changed. */
export const LineActions = createContext<{ insert: (edge: string) => void; remove: (edge: string) => void } | null>(null);

/** Shows the whole drawing with some air around it. On a phone that would be too small to read, so there it starts at the first two steps. */
export const firstView = (graph: Graph) => {
  const start = graph.nodes.find((n) => n.type === 'start')?.id;
  const next = graph.edges.find((e) => e.source === start)?.target;
  return { padding: '6%', maxZoom: 1.05, nodes: window.innerWidth < 768 && start && next ? [{ id: start }, { id: next }] : undefined } as const;
};

export const toEdge = (e: Graph['edges'][number], steps?: Map<string, RunStep>): TrackEdge => ({
  id: e.id, type: 'track', source: e.source, target: e.target, sourceHandle: e.branch,
  data: { branch: e.branch, from: steps?.get(e.source)?.status, to: steps?.get(e.target)?.status },
  ariaLabel: `Line from ${e.source}${e.branch ? ` (${e.branch})` : ''} to ${e.target}`,
});

/** position is the middle of the left side, so that steps of different height still line up. */
export const NODE_ORIGIN: [number, number] = [0, 0.5];

const StepPlate = memo(function StepPlate({ data, isConnectable }: NodeProps<StepNode>) {
  const { step, problem, run } = data;
  const status = run?.status;
  const question = step.type === 'condition';
  const busy = status === 'running' || status === 'waiting';

  return (
    <div className={cx('plate relative flex w-54 overflow-visible rounded-plate border-[3px] text-left transition-[opacity,background-color] duration-300', question ? 'h-24' : 'h-18',
      status === 'failed' ? 'border-bad bg-bad-soft' : busy ? 'border-bad bg-sheet' : 'border-track bg-sheet', (status === 'skipped' || status === 'cancelled') && 'opacity-55')}>
      <span className={cx('grid w-10 shrink-0 place-items-center text-[#f4f6f0]', status === 'failed' || busy ? 'bg-[#a82313]' : 'bg-track')}><Icon name={step.type} size={20} /></span>
      <span className={cx('flex min-w-0 flex-1 flex-col justify-center px-2.5', question && 'pr-11')}>
        <span className="line-clamp-2 font-narrow text-[1.0625rem] font-bold leading-[1.1]">{labelOf(step)}</span>
        <span className="truncate text-[0.8125rem] leading-snug text-ink-2">
          {run ? (status === 'succeeded' ? `${STATUS.succeeded}${run.reused ? ', kept' : run.duration_ms !== null ? ` in ${duration(run.duration_ms)}` : ''}` : `${STATUS[run.status]}${run.attempt > 1 ? `, try ${run.attempt}` : ''}`) : summaryOf(step)}
        </span>
      </span>
      {run && <span className="absolute -right-2 -top-2 grid rounded-full bg-sheet p-[3px]"><Lamp status={run.status} /></span>}
      {problem && !run && <span className="absolute -right-2.5 -top-2.5 grid size-6 place-items-center rounded-full border-2 border-track bg-bad font-bold leading-none text-sheet" title={problem}>!</span>}

      {step.type !== 'start' && <Handle type="target" position={Position.Left} isConnectable={isConnectable} aria-label={`Way into ${labelOf(step)}`} />}
      {step.type !== 'result' && !question && <Handle type="source" position={Position.Right} isConnectable={isConnectable} aria-label={`Way out of ${labelOf(step)}`} />}
      {question && (['yes', 'no'] as const).map((exit) => (
        <span key={exit}>
          <span className="absolute right-4 text-[0.8125rem] font-bold capitalize" style={{ top: exit === 'yes' ? 12 : 60 }}>{exit}</span>
          <Handle id={exit} type="source" position={Position.Right} isConnectable={isConnectable} style={{ top: exit === 'yes' ? 21 : 69 }} aria-label={`${exit} way out of ${labelOf(step)}`} />
        </span>
      ))}
    </div>
  );
});

const Track = memo(function Track({ id, sourceX, sourceY, targetX, targetY, data, selected }: EdgeProps<TrackEdge>) {
  const actions = use(LineActions);
  const path = trackPath(sourceX, sourceY, targetX, targetY);
  const state = lineState(data?.from, data?.to);
  // A straight track has no height, so the mask gets its size from here and not from the path.
  const box = { x: Math.min(sourceX, targetX) - 60, y: Math.min(sourceY, targetY) - 60, width: Math.abs(targetX - sourceX) + 120, height: Math.abs(targetY - sourceY) + 240 };

  return (
    <>
      <path d={path} fill="none" stroke="transparent" strokeWidth={32} className="react-flow__edge-interaction" />
      <path d={path} className="track-bed" />
      <path d={path} className="track-lamps" />
      {state !== 'off' && (
        <>
          <mask id={`light-${id}`} maskUnits="userSpaceOnUse" {...box}><path d={path} pathLength={1} className="track-mask" /></mask>
          <path d={path} className={cx('track-light', state === 'busy' && 'is-busy')} mask={`url(#light-${id})`} />
        </>
      )}
      {selected && actions && (
        <EdgeLabelRenderer>
          <div className="nodrag nopan pointer-events-auto absolute flex rounded-plate border-2 border-track bg-sheet" style={{ transform: `translate(-50%, -50%) translate(${(sourceX + targetX) / 2}px, ${(sourceY + targetY) / 2}px)`, zIndex: 10 }}>
            <IconButton icon="plus" small label="Put a step in this line" onClick={() => actions.insert(id)} />
            <IconButton icon="trash" small label="Remove this line" onClick={() => actions.remove(id)} />
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

export const nodeTypes = { step: StepPlate };
export const edgeTypes = { track: Track };

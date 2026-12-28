import type { Graph, StepStatus } from '@/api/types';

/**
 * Lines run like tracks on a plan: level, then at 45 degrees, then level again.
 * Going back to the left leaves below both steps, so it never hides behind one.
 */
export function trackPath(sx: number, sy: number, tx: number, ty: number, stub = 24): string {
  const dx = tx - sx;
  const dy = ty - sy;
  if (Math.abs(dy) < 1 && dx > 0) return `M${sx} ${sy}L${tx} ${ty}`;
  if (dx < stub * 2) {
    const low = Math.max(sy, ty) + stub * 3.5;
    const c = stub / 2;
    return `M${sx} ${sy}L${sx + stub - c} ${sy}L${sx + stub} ${sy + c}L${sx + stub} ${low - c}L${sx + stub - c} ${low}L${tx - stub + c} ${low}L${tx - stub} ${low - c}L${tx - stub} ${ty + c}L${tx - stub + c} ${ty}L${tx} ${ty}`;
  }
  const slope = Math.min(Math.abs(dy), dx - stub * 2);
  const from = sx + (dx - slope) / 2;
  return `M${sx} ${sy}L${from} ${sy}L${from + slope} ${ty}L${tx} ${ty}`;
}

/** Was this line used? A line counts as used when its step is done and the next one was not skipped. */
export function lineState(from: StepStatus | undefined, to: StepStatus | undefined): 'off' | 'lit' | 'busy' {
  if (from !== 'succeeded' || !to || ['pending', 'skipped', 'cancelled'].includes(to)) return 'off';
  return ['running', 'queued', 'waiting'].includes(to) ? 'busy' : 'lit';
}

const DX = 62 / 312;
const DY = 15 / 120;

/** The whole workflow as a small track plan, with the lamps of its last run. */
export function MiniTrack({ graph, steps, label, className }: { graph: Graph; steps?: Record<string, StepStatus>; label: string; className?: string }) {
  const at = new Map(graph.nodes.map((n) => [n.id, { x: n.position.x * DX, y: n.position.y * DY }]));
  const xs = [...at.values()].map((p) => p.x);
  const ys = [...at.values()].map((p) => p.y);
  if (!xs.length) return null;
  const [left, top] = [Math.min(...xs) - 10, Math.min(...ys) - 10];
  const width = Math.max(...xs) - left + 10;
  const height = Math.max(...ys) - top + 10;

  const paths = graph.edges.flatMap((e) => {
    const [a, b] = [at.get(e.source), at.get(e.target)];
    return a && b ? [{ id: e.id, d: trackPath(a.x, a.y, b.x, b.y, 5), state: lineState(steps?.[e.source], steps?.[e.target]) }] : [];
  });

  return (
    <svg viewBox={`${left} ${top} ${width} ${height}`} width={width * 1.15} height={height * 1.15} role="img" aria-label={label} className={className} style={{ maxWidth: '100%' }}>
      {paths.map((p) => <path key={p.id} d={p.d} fill="none" stroke="var(--track)" strokeWidth={6} strokeLinejoin="round" />)}
      {paths.map((p) => <path key={p.id} d={p.d} fill="none" stroke={p.state === 'lit' ? 'var(--lamp)' : p.state === 'busy' ? 'var(--busy)' : 'var(--track-off)'} strokeWidth={1.8} strokeDasharray="4 3" />)}
      {graph.nodes.map((n) => {
        const p = at.get(n.id)!;
        const s = steps?.[n.id];
        const fill = s === 'succeeded' ? 'var(--lamp)' : s === 'failed' || s === 'running' || s === 'waiting' || s === 'queued' ? 'var(--bad)' : 'var(--sheet)';
        return s === 'failed'
          ? <g key={n.id}><circle cx={p.x} cy={p.y} r={7} fill="var(--bad)" stroke="var(--track)" strokeWidth={2.5} /><path d={`M${p.x - 2.4} ${p.y - 2.4}l4.8 4.8m0-4.8l-4.8 4.8`} stroke="var(--sheet)" strokeWidth={1.8} /></g>
          : <circle key={n.id} cx={p.x} cy={p.y} r={5} fill={fill} stroke="var(--track)" strokeWidth={2.5} opacity={s === 'skipped' ? 0.55 : 1} />;
      })}
    </svg>
  );
}

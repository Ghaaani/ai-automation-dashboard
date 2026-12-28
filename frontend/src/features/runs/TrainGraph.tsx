import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Run, StepStatus, Timing } from '@/api/types';
import { into } from '@/workflow/graph';
import { cx, dateTime, duration, STATUS } from '@/ui/format';

/**
 * Railways plan with a "train graph": stations down the side, time across, one line per train.
 * Here a station is a step. A level piece is a step at work, a slanted piece leads to the next one.
 */
const ROW = 40;
const TOP = 26;

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    if (!ref.current) return;
    const watch = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Round times for the axis, about six of them. */
export function ticks(total: number): number[] {
  const rough = total / 6;
  const size = 10 ** Math.floor(Math.log10(Math.max(rough, 1)));
  const step = [1, 2, 5, 10].find((s) => s * size >= rough)! * size;
  return Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step);
}

const color = (status: StepStatus) => (status === 'failed' ? 'var(--bad)' : status === 'cancelled' ? 'var(--ink-2)' : ['running', 'waiting', 'queued'].includes(status) ? 'var(--busy)' : 'var(--ink)');

function Frame({ labels, total, height, children }: { labels: { id: string; name: string; note?: string; dim?: boolean; bad?: boolean; press?: () => void; pressed?: boolean }[]; total: number; height: number; children: (x: (ms: number) => number, width: number) => React.ReactNode }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const x = (ms: number) => 8 + (ms / total) * (width - 28);
  return (
    <div className="grid grid-cols-[minmax(6.5rem,28%)_minmax(0,1fr)] md:grid-cols-[13rem_minmax(0,1fr)]">
      <ul style={{ paddingTop: TOP }}>
        {labels.map((l) => {
          const inside = <><span className={cx('block truncate font-semibold leading-tight', l.bad && 'text-bad')}>{l.name}</span>{l.note && <span className="block truncate text-xs leading-tight text-ink-2">{l.note}</span>}</>;
          return (
            <li key={l.id} style={{ height: ROW }} className={cx('flex items-center pr-3', l.dim && 'opacity-60')}>
              {l.press ? <button type="button" aria-pressed={l.pressed} className={cx('w-full rounded-[2px] px-1.5 py-0.5 text-left hover:bg-sheet-2', l.pressed && 'bg-press text-press-ink [&_span]:!text-press-ink')} onClick={l.press}>{inside}</button> : <span className="min-w-0 px-1.5">{inside}</span>}
            </li>
          );
        })}
      </ul>
      <div ref={ref} className="min-w-0">
        <svg width={width} height={height} className="block overflow-visible">
          {ticks(total).map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={TOP} y2={height} stroke="var(--line)" />
              <text x={x(t)} y={14} textAnchor={t === 0 ? 'start' : 'middle'} fontSize="12" fill="var(--ink-2)">{t === 0 ? '0' : duration(t)}</text>
            </g>
          ))}
          {labels.map((l, i) => <line key={l.id} x1={0} x2={width} y1={TOP + (i + 0.5) * ROW} y2={TOP + (i + 0.5) * ROW} stroke="var(--line)" strokeDasharray="2 4" />)}
          {children(x, width)}
        </svg>
      </div>
    </div>
  );
}

/** One run, growing while it happens. */
export function TrainGraph({ run, selected, onSelect }: { run: Run; selected: string | null; onSelect: (id: string) => void }) {
  const over = run.finished_at !== null;
  const now = useNow(!over);
  const start = Date.parse(run.started_at ?? run.created_at);
  const end = over ? Date.parse(run.finished_at!) : Math.max(now, start);
  const total = Math.max(end - start, 200) * (over ? 1.02 : 1.12);
  const steps = run.steps ?? [];
  const row = new Map(steps.map((s, i) => [s.node_id, i]));
  const y = (id: string) => TOP + (row.get(id)! + 0.5) * ROW;
  const at = (iso: string) => Math.max(0, Date.parse(iso) - start);
  const byId = new Map(steps.map((s) => [s.node_id, s]));

  return (
    <Frame total={total} height={TOP + steps.length * ROW + 6} labels={steps.map((s) => ({
      id: s.node_id, name: s.label, bad: s.status === 'failed', dim: ['pending', 'skipped', 'cancelled'].includes(s.status) && !s.started_at,
      note: s.reused ? 'Kept from the last run' : s.status === 'succeeded' ? duration(s.duration_ms) : `${STATUS[s.status]}${s.attempt > 1 ? `, try ${s.attempt}` : ''}`,
      press: () => onSelect(s.node_id), pressed: selected === s.node_id,
    }))}>
      {(x) => (
        <>
          {steps.flatMap((s) => !s.started_at || s.status === 'skipped' ? [] : into(run.graph!, s.node_id).flatMap((e) => {
            const from = byId.get(e.source);
            if (from?.status !== 'succeeded' || !from.finished_at) return [];
            return <line key={e.id} x1={x(at(from.finished_at))} y1={y(from.node_id)} x2={x(at(s.started_at!))} y2={y(s.node_id)} stroke="var(--ink)" strokeWidth={1.75} />;
          }))}
          {steps.filter((s) => s.started_at).map((s) => {
            const from = x(at(s.started_at!));
            const to = Math.max(from + 5, x(s.finished_at ? at(s.finished_at) : end - start));
            return (
              <g key={s.node_id} onClick={() => onSelect(s.node_id)} className="cursor-pointer">
                <rect x={from - 6} y={y(s.node_id) - ROW / 2} width={to - from + 12} height={ROW} fill="transparent" />
                <line x1={from} x2={to} y1={y(s.node_id)} y2={y(s.node_id)} stroke={color(s.status)} strokeWidth={9} strokeDasharray={s.reused ? '3 3' : undefined} />
                {s.status === 'failed' && <path d={`M${to - 5} ${y(s.node_id) - 11}l10 10m0-10l-10 10`} stroke="var(--bad)" strokeWidth={3} transform={`translate(12 6)`} />}
                <title>{`${s.label}: ${STATUS[s.status]} ${duration(s.duration_ms)}`}</title>
              </g>
            );
          })}
          {!over && <line x1={x(end - start)} x2={x(end - start)} y1={TOP - 6} y2={TOP + steps.length * ROW} stroke="var(--busy)" strokeWidth={1.5} />}
        </>
      )}
    </Frame>
  );
}

function useNow(running: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (calm) {
      const timer = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(timer);
    }
    let frame = requestAnimationFrame(function tick() {
      setNow(Date.now());
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [running]);
  return now;
}

/** The last runs of one workflow over each other, to see which step is slow and which run was odd. */
export function StringLines({ runs }: { runs: Timing[] }) {
  const [active, setActive] = useState<string | null>(null);
  const names = useMemo(() => {
    // Down the side in the order the steps start. Runs can take different branches, so each step
    // goes one row below the deepest step that ever came just before it.
    const steps = new Map<string, { name: string; depth: number }>();
    const orders = runs.map((run) => run.steps.toSorted((a, b) => a.from - b.from || a.to - b.to));
    for (const order of orders) for (const s of order) steps.set(s.node_id, { name: s.label, depth: 0 });
    for (let again = steps.size, moved = true; moved && again > 0; again--) {
      moved = false;
      for (const order of orders) {
        for (let i = 1; i < order.length; i++) {
          const [before, step] = [steps.get(order[i - 1]!.node_id)!, steps.get(order[i]!.node_id)!];
          if (step.depth <= before.depth) { step.depth = before.depth + 1; moved = true; }
        }
      }
    }
    return [...steps].toSorted(([, a], [, b]) => a.depth - b.depth).map(([id, { name }]) => [id, name] as const);
  }, [runs]);
  const row = new Map(names.map(([id], i) => [id, i]));
  const y = (id: string) => TOP + (row.get(id)! + 0.5) * ROW;
  const total = Math.max(...runs.map((r) => r.duration_ms), 200) * 1.03;
  const shown = runs.find((r) => r.id === active) ?? null;

  return (
    <div>
      <p className="mb-2 min-h-6 text-[0.9375rem]" aria-live="polite">
        {shown ? <><strong>{dateTime(shown.created_at)}</strong>: {STATUS[shown.status].toLowerCase()}, {duration(shown.duration_ms)}. <Link to={`/runs/${shown.id}`}>Open this run</Link></> : <span className="text-ink-2">Point at a line, or choose a run below, to single it out.</span>}
      </p>
      <Frame total={total} height={TOP + names.length * ROW + 6} labels={names.map(([id, name]) => ({ id, name }))}>
        {(x) => runs.toSorted((a, b) => Number(a.id === active) - Number(b.id === active)).map((run) => {
          const points = run.steps.toSorted((a, b) => a.from - b.from || a.to - b.to).flatMap((s) => [`${x(s.from)},${y(s.node_id)}`, `${Math.max(x(s.to), x(s.from) + 1)},${y(s.node_id)}`]).join(' ');
          const bad = run.status === 'failed' || run.status === 'timed_out';
          const last = run.steps.toSorted((a, b) => a.to - b.to).at(-1);
          return (
            <g key={run.id} onPointerEnter={() => setActive(run.id)} className="cursor-pointer" opacity={active && active !== run.id ? 0.18 : 1}>
              <polyline points={points} fill="none" stroke="transparent" strokeWidth={14} />
              <polyline points={points} fill="none" stroke={bad ? 'var(--bad)' : 'var(--ink)'} strokeWidth={active === run.id ? 4 : 1.75} strokeOpacity={active === run.id ? 1 : 0.62} strokeLinejoin="round" />
              {bad && last && <circle cx={x(last.to)} cy={y(last.node_id)} r={5} fill="var(--bad)" />}
            </g>
          );
        })}
      </Frame>
      <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Runs in this chart">
        {runs.map((r) => (
          <li key={r.id}><button type="button" aria-pressed={active === r.id} className={cx('tag tabular-nums', active === r.id && '!bg-press !text-press-ink')} onClick={() => setActive(active === r.id ? null : r.id)}>{r.status !== 'succeeded' && <span className="font-bold">{STATUS[r.status]},</span>}{duration(r.duration_ms)}</button></li>
        ))}
      </ul>
    </div>
  );
}

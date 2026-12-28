import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useRuns, useWorkflows, type RunFilter } from '@/api/queries';
import { Empty, Loading, PageHead, Pager, Problem, Status } from '@/ui';
import { cx, dateTime, duration, TRIGGER } from '@/ui/format';

export function RunsPage() {
  // The filters live in the address, so a filtered list can be saved and shared.
  const [params, setParams] = useSearchParams();
  const get = (key: string) => params.get(key) ?? '';
  const set = (key: string, value: string) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    return next;
  }, { replace: true });
  const [q, setQ] = useState(get('q'));
  const workflows = useWorkflows();
  const filtered = [...params.keys()].some((k) => k !== 'page');

  return (
    <>
      <PageHead title="Runs">Every start of a workflow, with what each step did.</PageHead>
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(12rem,1.4fr)_repeat(3,minmax(9rem,1fr))_auto_auto_auto]" role="search">
        <input className="field max-sm:col-span-2" type="search" aria-label="Search in names and errors" placeholder="Search in names and errors" value={q} onChange={(e) => { setQ(e.target.value); set('q', e.target.value); }} />
        <select className="field" aria-label="Status" value={get('status')} onChange={(e) => set('status', e.target.value)}>
          <option value="">Any status</option><option value="active">Going now</option><option value="succeeded">Done</option><option value="problem">Failed</option><option value="cancelled">Stopped</option>
        </select>
        <select className="field" aria-label="Workflow" value={get('workflow')} onChange={(e) => set('workflow', e.target.value)}>
          <option value="">Any workflow</option>{workflows.data?.data.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <select className="field" aria-label="How it was started" value={get('trigger')} onChange={(e) => set('trigger', e.target.value)}>
          <option value="">Started any way</option>{Object.entries(TRIGGER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input className="field" type="date" aria-label="From this day" title="From this day" value={get('from')} onChange={(e) => set('from', e.target.value)} />
        <input className="field" type="date" aria-label="Until this day" title="Until this day" value={get('to')} onChange={(e) => set('to', e.target.value)} />
        <button type="button" className="btn btn-plain" disabled={!filtered} onClick={() => { setQ(''); setParams({}, { replace: true }); }}>Clear</button>
      </div>
      <RunTable filter={{ q: get('q'), status: get('status'), trigger: get('trigger'), workflow: Number(get('workflow')) || null, from: get('from'), to: get('to'), page: Number(get('page')) || 1 }} onPage={(p) => set('page', String(p))} filtered={filtered} />
    </>
  );
}

export function RunTable({ filter, onPage, hideWorkflow, filtered }: { filter: RunFilter; onPage: (page: number) => void; hideWorkflow?: boolean; filtered?: boolean }) {
  const runs = useRuns(filter);
  if (runs.error) return <Problem error={runs.error} retry={() => runs.refetch()} />;
  if (runs.isPending) return <Loading rows={6} />;
  if (runs.data.data.length === 0) return <div className="sheet"><Empty title={filtered ? 'No run matches' : 'No runs yet'}>{filtered ? 'Take away a filter to see more.' : 'Open a workflow and press Run.'}</Empty></div>;

  return (
    <>
      <ul className={cx('sheet divide-y divide-line', runs.isPlaceholderData && 'opacity-60')}>
        {runs.data.data.map((r) => (
          <li key={r.id}>
            <Link to={`/runs/${r.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 px-4 py-3 no-underline hover:bg-sheet-2 md:grid-cols-[8.5rem_minmax(0,1fr)_7rem_6rem_8rem] md:items-center">
              <Status status={r.status} className="max-md:order-2" />
              <span className="min-w-0 max-md:order-1">
                {!hideWorkflow && <span className="block truncate font-semibold">{r.workflow.name}</span>}
                {r.error && r.status !== 'cancelled' ? <span className="block truncate text-sm text-ink-2">{r.error}</span> : hideWorkflow && <span className="block truncate text-sm text-ink-2">{Object.values(r.input).filter(Boolean).join(', ') || 'No input'}</span>}
              </span>
              <span className="text-[0.9375rem] text-ink-2 max-md:order-3">{TRIGGER[r.trigger]}<span className="md:hidden">, {dateTime(r.created_at)}</span></span>
              <span className="text-right tabular-nums max-md:order-4">{duration(r.duration_ms)}</span>
              <span className="text-right text-[0.9375rem] tabular-nums text-ink-2 max-md:hidden">{dateTime(r.created_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Pager page={runs.data.meta.current_page} last={runs.data.meta.last_page} onPage={onPage} />
    </>
  );
}

import { useState } from 'react';
import { Link } from 'react-router';
import { useMeta, useUsage } from '@/api/queries';
import type { Sums, Usage } from '@/api/types';
import { Empty, Loading, PageHead, Problem } from '@/ui';
import { DayBars } from '@/ui/DayBars';
import { cx, day, duration, money, number, plural } from '@/ui/format';

const tokens = (s: Sums) => s.input_tokens + s.output_tokens;
const SOURCE: Record<string, string> = { run: 'Workflows', chat: 'Chat', check: 'Key checks' };

export function UsagePage() {
  const [days, setDays] = useState(30);
  const usage = useUsage(days);
  return (
    <>
      <PageHead title="Usage" actions={
        <div role="group" aria-label="Period" className="flex overflow-hidden rounded-plate border-[1.5px] border-ink bg-sheet">
          {[7, 30, 90].map((d) => <button key={d} type="button" aria-pressed={days === d} className={cx('px-3.5 py-2 font-semibold', days === d ? 'bg-press text-press-ink' : 'hover:bg-sheet-2')} onClick={() => setDays(d)}>{d} days</button>)}
        </div>
      }>What the AI steps and the chat used, and how your runs went.</PageHead>
      {usage.error && <Problem error={usage.error} retry={() => usage.refetch()} />}
      {usage.isPending && <Loading rows={6} />}
      {usage.data && <div className={cx('grid gap-8 transition-opacity', usage.isPlaceholderData && 'opacity-60')}><Report data={usage.data} /></div>}
    </>
  );
}

function Report({ data }: { data: Usage }) {
  const meta = useMeta();
  const { totals, runs } = data;
  const failed = (runs.by_status.failed ?? 0) + (runs.by_status.timed_out ?? 0);
  const ended = Object.values(runs.by_status).reduce((n, x) => n + x, 0);
  const onlyDemo = data.models.length > 0 && data.models.every((m) => m.provider === 'demo');
  if (ended === 0 && totals.calls === 0) return <div className="sheet"><Empty title="Nothing to count yet">Run a workflow with an AI step, or ask something in the chat.</Empty></div>;

  const facts: [string, string, string][] = [
    ['Tokens', number(tokens(totals)), plural(totals.calls, 'AI answer')],
    ['Cost', money(totals.cost_micros), onlyDemo ? 'demo answers are free' : totals.unpriced ? `${plural(totals.unpriced, 'answer')} without a known price` : 'estimate, from the price list'],
    ['Runs', number(ended), failed ? `${failed} failed` : 'none failed'],
    ['Usual run', runs.median_ms === null ? '–' : duration(runs.median_ms), 'half are faster'],
  ];

  return (
    <>
      <dl className="grid grid-cols-2 overflow-hidden rounded-plate border-2 border-track bg-track lg:grid-cols-4 gap-[2px]">
        {facts.map(([name, value, note]) => <div key={name} className="bg-sheet px-5 py-4"><dt className="font-semibold">{name}</dt><dd className="font-narrow text-[2rem] font-bold leading-tight">{value}</dd><dd className="hint">{note}</dd></div>)}
      </dl>

      <div className="grid gap-8 xl:grid-cols-2">
        <section aria-labelledby="t"><h2 id="t" className="mb-3">Tokens per day</h2><div className="sheet p-4"><DayBars unit="token" days={data.days.map((d) => ({ day: d.day, parts: [{ name: 'Tokens', value: tokens(d), color: 'var(--bar)' }] }))} dayLabel={(d) => day(d)} /></div></section>
        <section aria-labelledby="r"><h2 id="r" className="mb-3">Runs per day</h2><div className="sheet p-4"><DayBars unit="run" days={runs.by_day.map((d) => ({ day: d.day, parts: [{ name: 'Done', value: d.succeeded, color: 'var(--good)' }, { name: 'Failed', value: d.failed, color: 'var(--bad)' }, { name: 'Stopped', value: d.cancelled, color: 'var(--track-off)' }] }))} dayLabel={(d) => day(d)} /></div></section>
      </div>

      <div className="grid gap-8 xl:grid-cols-2">
        <Shares title="By workflow" rows={data.workflows.map((w) => ({ key: String(w.id), name: <Link to={`/workflows/${w.id}/history`} className="no-underline hover:underline">{w.name}</Link>, sums: w }))} />
        <Shares title="By place" rows={data.sources.map((s) => ({ key: s.source, name: SOURCE[s.source] ?? s.source, sums: s }))} />
      </div>

      <section aria-labelledby="m">
        <h2 id="m" className="mb-3">By model</h2>
        <div className="sheet overflow-x-auto">
          <table className="w-full min-w-xl text-left tabular-nums [&_td]:px-4 [&_td]:py-2.5 [&_th]:px-4 [&_th]:py-2.5">
            <thead className="border-b-2 border-track"><tr><th>Model</th><th>Answers</th><th className="text-right">Tokens in</th><th className="text-right">Tokens out</th><th className="text-right">Cost</th></tr></thead>
            <tbody className="divide-y divide-line">
              {data.models.map((m) => <tr key={m.provider + m.model}><td>{m.model}{m.provider === 'demo' && <span className="tag ml-2">Demo</span>}</td><td>{number(m.calls)}</td><td className="text-right">{number(m.input_tokens)}</td><td className="text-right">{number(m.output_tokens)}</td><td className="text-right">{m.unpriced ? 'No price known' : money(m.cost_micros)}</td></tr>)}
            </tbody>
          </table>
        </div>
        <p className="hint mt-2">Costs are estimates from OpenAI’s public price list of {meta.data && day(meta.data.prices_checked_on, { day: 'numeric', month: 'long', year: 'numeric' })}. Your OpenAI invoice is the one that counts. Demo tokens are a rough count of letters.</p>
      </section>
    </>
  );
}

function Shares({ title, rows }: { title: string; rows: { key: string; name: React.ReactNode; sums: Sums }[] }) {
  const top = Math.max(...rows.map((r) => tokens(r.sums)), 1);
  return (
    <section>
      <h2 className="mb-3">{title}</h2>
      <ul className="sheet grid gap-3 p-4">
        {rows.length === 0 && <li className="text-ink-2">Nothing yet.</li>}
        {rows.map((r) => (
          <li key={r.key}>
            <div className="flex justify-between gap-4"><span className="min-w-0 truncate font-medium">{r.name}</span><span className="whitespace-nowrap tabular-nums">{number(tokens(r.sums))} tokens</span></div>
            <div className="mt-1 h-2.5 rounded-r-[3px]" style={{ width: `${Math.max(1, (tokens(r.sums) / top) * 100)}%`, background: 'var(--bar)' }} />
          </li>
        ))}
      </ul>
    </section>
  );
}

import { Link } from 'react-router';
import { useAiKey, useDashboard } from '@/api/queries';
import type { Dashboard, Run } from '@/api/types';
import { useUser } from '@/app/session';
import { Empty, Loading, PageHead, Problem, Status } from '@/ui';
import { ago, day, duration, number, plural, STATUS, TRIGGER } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { DayBars } from '@/ui/DayBars';
import { MiniTrack } from '@/workflow/track';

export function DashboardPage() {
  const board = useDashboard();
  const user = useUser();
  const data = board.data;

  return (
    <>
      <PageHead title={data ? headline(data) : `Hello ${user.name}`} actions={<Link to="/workflows" className="btn btn-press"><Icon name="plus" size={18} />New workflow</Link>}>
        {data && data.counts.runs > 0 && `${plural(data.counts.workflows, 'workflow')}, ${plural(data.counts.prompts, 'prompt')} and ${plural(data.counts.runs, 'run')} so far.`}
      </PageHead>
      {board.error && !data && <Problem error={board.error} retry={() => board.refetch()} />}
      {board.isPending && <Loading rows={5} />}
      {data && (data.counts.workflows === 0 ? <First /> : <Board data={data} />)}
    </>
  );
}

function headline(data: Dashboard): string {
  if (data.counts.workflows === 0) return 'Your board is empty';
  if (data.active.length) return `${plural(data.active.length, 'run')} going right now`;
  if (data.problems.length) return `${plural(data.problems.length, 'run needs', 'runs need')} a look`;
  return 'All lines are clear';
}

function First() {
  return (
    <div className="sheet">
      <Empty title="Start with a finished example" action={<Link to="/workflows" className="btn btn-press">Choose an example</Link>}>
        Three small workflows are ready to try. Take one, run it, and change it until it does what you need.
      </Empty>
    </div>
  );
}

function Board({ data }: { data: Dashboard }) {
  return (
    <div className="grid gap-8">
      <section aria-labelledby="lines">
        <h2 id="lines" className="sr-only">Your workflows and their last run</h2>
        <ul className="overflow-hidden rounded-plate border-2 border-track">
          {data.lines.map((line) => (
            <li key={line.id} className="tiles relative grid items-center gap-x-6 gap-y-2 border-b-2 border-track px-4 py-4 last:border-0 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_auto]">
              <div className="min-w-0">
                <h3 className="truncate"><Link to={`/workflows/${line.id}`} className="no-underline hover:underline">{line.name}</Link></h3>
                <p className="text-sm text-ink-2">{line.run ? `${STATUS[line.run.status]} ${ago(line.run.created_at)}${line.run.duration_ms ? `, in ${duration(line.run.duration_ms)}` : ''}` : 'Never run'}</p>
              </div>
              <div className="min-w-0"><MiniTrack graph={line.graph} steps={line.run?.steps} label={line.run ? `Last run: ${Object.values(line.run.steps).filter((s) => s === 'succeeded').length} of ${line.graph.nodes.length} steps done` : `${line.graph.nodes.length} steps`} /></div>
              {line.run && <Link to={`/runs/${line.run.id}`} className="btn btn-small justify-self-start bg-sheet sm:justify-self-end">{line.run.status === 'running' || line.run.status === 'queued' ? 'Watch it' : 'See the run'}</Link>}
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <section aria-labelledby="recent">
          {data.problems.length > 0 && (
            <div className="mb-8">
              <h2 className="mb-3">Needs a look</h2>
              <ul className="sheet divide-y divide-line">{data.problems.map((r) => <RunRow key={r.id} run={r} error />)}</ul>
            </div>
          )}
          <div className="mb-3 flex items-baseline justify-between">
            <h2 id="recent">Latest runs</h2>
            <Link to="/runs" className="font-medium underline underline-offset-4">All runs</Link>
          </div>
          {data.recent.length ? <ul className="sheet divide-y divide-line">{data.recent.map((r) => <RunRow key={r.id} run={r} />)}</ul> : <p className="sheet p-5 text-ink-2">No runs yet. Open a workflow and press Run.</p>}
        </section>

        <div className="grid content-start gap-8">
          <section aria-labelledby="week">
            <h2 id="week" className="mb-3">This week</h2>
            <div className="sheet p-4">
              <DayBars days={data.week.map((d) => ({ day: d.day, parts: [{ name: 'Done', value: d.succeeded, color: 'var(--good)' }, { name: 'Failed', value: d.failed, color: 'var(--bad)' }] }))} unit="run" dayLabel={(d) => day(d, { weekday: 'short' })} height={132} />
            </div>
          </section>
          <Tokens />
        </div>
      </div>
    </div>
  );
}

function RunRow({ run, error }: { run: Run; error?: boolean }) {
  return (
    <li>
      <Link to={`/runs/${run.id}`} className="grid grid-cols-[1fr_auto] items-center gap-x-4 px-4 py-2.5 no-underline hover:bg-sheet-2">
        <span className="min-w-0">
          <span className="block truncate font-semibold">{run.workflow.name}</span>
          <span className="line-clamp-2 block text-sm text-ink-2">{error && run.error ? run.error : `${TRIGGER[run.trigger]}, ${ago(run.created_at)}`}</span>
        </span>
        <Status status={run.status} className="text-[0.9375rem]" />
      </Link>
    </li>
  );
}

function Tokens() {
  const key = useAiKey();
  const limit = useUser().settings.daily_token_limit;
  if (!key.data) return null;
  const used = key.data.tokens_today;
  const share = limit ? Math.min(1, used / limit) : 1;
  return (
    <section aria-labelledby="tokens">
      <h2 id="tokens" className="mb-3">AI today</h2>
      <div className="sheet grid gap-2 p-4">
        <p><strong className="text-xl tabular-nums">{number(used)}</strong> of {number(limit)} tokens</p>
        <div className="h-3 overflow-hidden rounded-[2px] bg-sheet-2" role="meter" aria-label="Share of today’s token limit" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used}>
          <div className="h-full" style={{ width: `${Math.max(share * 100, used ? 1 : 0)}%`, background: share >= 1 ? 'var(--bad)' : share >= 0.8 ? 'var(--wait)' : 'var(--bar)' }} />
        </div>
        {key.data.provider === 'demo' && <p className="hint">Demo answers are on, so no AI model is called and nothing costs money. <Link to="/settings">Connect OpenAI</Link></p>}
      </div>
    </section>
  );
}

import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useTimings, useWorkflow } from '@/api/queries';
import { RunTable } from '@/features/runs/RunsPage';
import { StringLines } from '@/features/runs/TrainGraph';
import { Empty, Loading, PageHead, Problem } from '@/ui';
import { duration } from '@/ui/format';
import { WorkflowTabs } from './WorkflowTabs';

export function HistoryPage() {
  const id = Number(useParams().id);
  const workflow = useWorkflow(id);
  const timings = useTimings(id);
  const [page, setPage] = useState(1);
  const runs = timings.data ?? [];
  const slowest = slowestStep(runs);

  return (
    <>
      <PageHead title={workflow.data?.data.name ?? '…'} actions={<Link to={`/workflows/${id}`} className="btn">Open the board</Link>} />
      <div className="mb-6 border-b-2 border-track"><WorkflowTabs id={id} /></div>
      {timings.error && <Problem error={timings.error} retry={() => timings.refetch()} />}
      {timings.isPending && <Loading />}
      {timings.data && (runs.length === 0 ? <div className="sheet"><Empty title="Not run yet" action={<Link to={`/workflows/${id}`} className="btn btn-press">Go and run it</Link>}>After the first run you can see here how long every step takes.</Empty></div> : (
        <div className="grid gap-8">
          <section aria-labelledby="speed">
            <h2 id="speed">Where the time goes</h2>
            <p className="mb-3 mt-1 max-w-[68ch] text-ink-2">The last {runs.length} runs, laid over each other like trains on a timetable. A long level piece is a step that takes its time.{slowest && ` Most of it goes to “${slowest.label}”, usually ${duration(slowest.ms)}.`}</p>
            <div className="sheet p-4"><StringLines runs={runs} /></div>
          </section>
          <section aria-labelledby="all"><h2 id="all" className="mb-3">Runs of this workflow</h2><RunTable filter={{ workflow: id, page }} onPage={setPage} hideWorkflow /></section>
        </div>
      ))}
    </>
  );
}

function slowestStep(runs: { steps: { label: string; from: number; to: number }[] }[]): { label: string; ms: number } | null {
  const times = Map.groupBy(runs.flatMap((r) => r.steps), (s) => s.label);
  const middle = [...times].map(([label, list]) => ({ label, ms: list.map((s) => s.to - s.from).sort((a, b) => a - b)[Math.floor(list.length / 2)]! }));
  return middle.sort((a, b) => b.ms - a.ms)[0] ?? null;
}

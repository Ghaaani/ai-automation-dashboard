import { useDeferredValue, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '@/api/client';
import { useChange, useConnections, useWorkflows, type FullWorkflow } from '@/api/queries';
import type { Graph, Workflow } from '@/api/types';
import { Dialog, Empty, Field, IconButton, Loading, messageOf, PageHead, Pager, Problem } from '@/ui';
import { ago, cx, plural, STATUS } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { useToast } from '@/ui/toast';
import { cleanGraph } from '@/workflow/steps';
import { MiniTrack } from '@/workflow/track';
import starters from '../../../../contract/starters.json';

const EXAMPLES = starters as unknown as { key: string; name: string; description: string; graph: Graph }[];
const LISTS = ['workflows', 'dashboard', 'runs'];

export function WorkflowsPage() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [making, setMaking] = useState(false);
  const [removing, setRemoving] = useState<Workflow | null>(null);
  const list = useWorkflows({ q: useDeferredValue(q), page });
  const navigate = useNavigate();
  const toast = useToast();
  const copy = useChange((id: number) => api<FullWorkflow>('POST', `/workflows/${id}/duplicate`), LISTS);
  const remove = useChange((id: number) => api('DELETE', `/workflows/${id}`), LISTS);

  return (
    <>
      <PageHead title="Workflows" actions={<button type="button" className="btn btn-press" onClick={() => setMaking(true)}><Icon name="plus" size={18} />New workflow</button>}>
        Each line is one workflow. Open it to change it or to run it.
      </PageHead>
      <input className="field mb-4 max-w-sm" type="search" placeholder="Search by name" aria-label="Search workflows by name" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      {list.error && <Problem error={list.error} retry={() => list.refetch()} />}
      {list.isPending && <Loading />}
      {list.data?.data.length === 0 && <div className="sheet">{q ? <Empty title="No workflow with this name" /> : <Empty title="No workflows yet" action={<button type="button" className="btn btn-press" onClick={() => setMaking(true)}>Make the first one</button>}>Start from an example or from an empty board.</Empty>}</div>}
      {Boolean(list.data?.data.length) && (
        <ul className={cx('overflow-hidden rounded-plate border-2 border-track', list.isPlaceholderData && 'opacity-60')}>
          {list.data!.data.map((w) => (
            <li key={w.id} className="tiles grid items-center gap-x-6 gap-y-3 border-b-2 border-track px-4 py-4 last:border-0 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)_auto]">
              <div className="min-w-0">
                <h2 className="text-xl"><Link to={`/workflows/${w.id}`} className="no-underline hover:underline">{w.name}</Link></h2>
                {w.description && <p className="line-clamp-2 text-[0.9375rem]">{w.description}</p>}
                <p className="mt-1 text-sm text-ink-2">{plural(w.runs_count, 'run')}{w.latest_run && `, last one ${STATUS[w.latest_run.status].toLowerCase()} ${ago(w.latest_run.created_at)}`}{w.webhook_enabled && ', webhook on'}</p>
              </div>
              <MiniTrack graph={cleanGraph(w.graph)} label={plural(w.graph.nodes.length, 'step')} />
              <div className="flex items-center gap-1">
                <Link to={`/workflows/${w.id}`} className="btn btn-small bg-sheet">Open</Link>
                <IconButton icon="copy" small label={`Duplicate ${w.name}`} onClick={() => copy.mutate(w.id, { onSuccess: (r) => void navigate(`/workflows/${r.data.id}`), onError: toast.fail })} />
                <IconButton icon="trash" small label={`Delete ${w.name}`} onClick={() => setRemoving(w)} />
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} last={list.data?.meta.last_page ?? 1} onPage={setPage} />

      <NewWorkflow open={making} onClose={() => setMaking(false)} />
      <Dialog open={removing !== null} onClose={() => setRemoving(null)} title="Delete this workflow?">
        <p>“{removing?.name}” and its {plural(removing?.runs_count ?? 0, 'run')} will be gone for good.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => setRemoving(null)}>Keep it</button>
          <button type="button" className="btn btn-bad" disabled={remove.isPending} onClick={() => remove.mutate(removing!.id, { onSuccess: () => toast.say('Workflow deleted'), onError: toast.fail, onSettled: () => setRemoving(null) })}>Delete</button>
        </div>
      </Dialog>
    </>
  );
}

function NewWorkflow({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [choice, setChoice] = useState<string>(EXAMPLES[0]!.key);
  const navigate = useNavigate();
  const connections = useConnections();
  const example = EXAMPLES.find((e) => e.key === choice);
  const create = useChange((body: { name: string; description?: string; graph?: Graph }) => api<FullWorkflow>('POST', '/workflows', body), LISTS);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name'));
    const graph = example && structuredClone(example.graph);
    // The n8n example is ready at once when there is a connection to use.
    for (const node of graph?.nodes ?? []) if (node.type === 'n8n') node.config.connection_id = connections.data?.[0]?.id ?? null;
    create.mutate({ name, description: example?.description, graph }, { onSuccess: (r) => { onClose(); void navigate(`/workflows/${r.data.id}`); } });
  };

  return (
    <Dialog open={open} onClose={onClose} title="New workflow" wide>
      <form onSubmit={submit} className="grid gap-5">
        <fieldset className="grid gap-2">
          <legend className="label">Start from</legend>
          {[...EXAMPLES, null].map((ex) => {
            const key = ex?.key ?? 'empty';
            return (
              <label key={key} className={cx('grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 rounded-plate border-2 p-3', choice === key ? 'border-ink bg-sheet-2' : 'border-line')}>
                <input type="radio" name="start" className="mt-1 size-4.5 accent-ink" checked={choice === key} onChange={() => setChoice(key)} />
                <span className="min-w-0">
                  <span className="block font-bold">{ex?.name ?? 'An empty board'}</span>
                  <span className="block text-[0.9375rem] text-ink-2">{ex?.description ?? 'Only a Start step. You draw the rest.'}</span>
                  {ex && <span className="mt-2 block"><MiniTrack graph={ex.graph} label={plural(ex.graph.nodes.length, 'step')} /></span>}
                </span>
              </label>
            );
          })}
        </fieldset>
        <Field label="Name" error={create.error ? messageOf(create.error) : undefined}>{(p) => <input {...p} key={choice} name="name" className="field" required maxLength={120} defaultValue={example?.name ?? ''} />}</Field>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-press" disabled={create.isPending}>Create</button>
        </div>
      </form>
    </Dialog>
  );
}

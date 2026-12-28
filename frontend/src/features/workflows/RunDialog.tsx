import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, newKey } from '@/api/client';
import { startRun } from '@/api/queries';
import type { Graph } from '@/api/types';
import { Dialog, Field, messageOf } from '@/ui';
import { Icon } from '@/ui/icons';

/** Asks for the values the Start step wants, then starts the run and goes to watch it. */
export function RunDialog({ open, onClose, id, graph, before }: { open: boolean; onClose: () => void; id: number; graph: Graph; before?: () => Promise<unknown> }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const key = useRef(newKey());
  const fields = graph.nodes.find((n) => n.type === 'start')?.config.fields ?? [];

  const start = useMutation({
    mutationFn: async (input: Record<string, unknown>) => {
      await before?.();
      return startRun(id, input, key.current);
    },
    onSuccess: (run) => {
      client.setQueryData(['run', run.id], run);
      for (const list of ['runs', 'dashboard', 'workflows', 'notices']) void client.invalidateQueries({ queryKey: [list] });
      onClose();
      void navigate(`/runs/${run.id}`);
    },
    // The next press is a new wish, so it gets a new key.
    onSettled: () => { key.current = newKey(); },
  });
  const error = start.error instanceof ApiError ? start.error : null;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (!start.isPending) start.mutate(Object.fromEntries(fields.map((f) => [f.name, f.type === 'boolean' ? form.has(f.name) : form.get(f.name)])));
  };

  return (
    <Dialog open={open} onClose={() => { start.reset(); onClose(); }} title="Run this workflow">
      <form onSubmit={submit} className="grid gap-4">
        {start.error && Object.keys(error?.errors ?? {}).length === 0 && <p role="alert" className="rounded-plate bg-bad-soft px-3 py-2 font-medium">{messageOf(start.error)}</p>}
        {fields.length === 0 && <p>This workflow asks for nothing at the start.</p>}
        {fields.map((f, i) => f.type === 'boolean'
          ? <label key={f.name} className="flex items-center gap-2.5 font-medium"><input type="checkbox" name={f.name} defaultChecked={f.sample === 'true'} className="size-4.5 accent-ink" />{f.name}</label>
          : (
            <Field key={f.name} label={`${f.name}${f.required ? '' : ' (optional)'}`} error={error?.field(`input.${f.name}`)}>
              {(p) => (f.type === 'number'
                ? <input {...p} name={f.name} type="number" step="any" className="field" defaultValue={f.sample} autoFocus={i === 0} />
                : <textarea {...p} name={f.name} rows={(f.sample?.length ?? 0) > 60 ? 4 : 1} className="field !min-h-10" defaultValue={f.sample} autoFocus={i === 0} />)}
            </Field>
          ))}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-press" disabled={start.isPending}><Icon name="runs" size={16} />{start.isPending ? 'Starting…' : 'Start the run'}</button>
        </div>
      </form>
    </Dialog>
  );
}

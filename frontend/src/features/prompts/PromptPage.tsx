import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useBlocker, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '@/api/client';
import { useChange, useFacets, usePrompt } from '@/api/queries';
import type { ChatSession, Prompt, PromptVersion } from '@/api/types';
import { Dialog, Field, IconButton, Loading, messageOf, Problem } from '@/ui';
import { ago, cx } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { useToast } from '@/ui/toast';
import { placesIn } from '@/workflow/template';
import { diffWords } from './diff';

export function PromptPage() {
  const id = Number(useParams().id);
  const prompt = usePrompt(id);
  if (prompt.error) return <Problem error={prompt.error} retry={() => prompt.refetch()} />;
  if (!prompt.data) return <Loading />;
  return <Editor key={id} prompt={prompt.data} />;
}

const formOf = (p: Prompt) => ({ title: p.title, description: p.description, category: p.category ?? '', tags: p.tags.join(', '), draft_system: p.draft_system, draft_body: p.draft_body });

function Editor({ prompt }: { prompt: Prompt }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const facets = useFacets();
  const [form, setForm] = useState(() => formOf(prompt));
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState<'publish' | 'delete' | null>(null);
  const [compare, setCompare] = useState<number | null>(null);
  const saved = formOf(prompt);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const versions = prompt.versions ?? [];
  const latest = versions[0];
  const places = placesIn(`${form.draft_system} ${form.draft_body}`);
  const draftIsNew = form.draft_body !== (latest?.body ?? '') || form.draft_system !== (latest?.system ?? '');

  const touches = ['prompts', 'prompt'];
  const keep = (p: Prompt) => { client.setQueryData(['prompt', p.id], p); setForm(formOf(p)); };
  const save = useChange(() => api<{ data: Prompt }>('PATCH', `/prompts/${prompt.id}`, { ...form, tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean) }).then((r) => { keep(r.data); return r.data; }), touches);
  const publish = useChange(async () => { if (dirty) await save.mutateAsync(undefined); return api<{ data: Prompt }>('POST', `/prompts/${prompt.id}/versions`, { note }).then((r) => { keep(r.data); return r.data; }); }, touches);
  const restore = useChange((n: number) => api<{ data: Prompt }>('POST', `/prompts/${prompt.id}/versions/${n}/restore`).then((r) => { keep(r.data); return r.data; }), touches);
  const remove = useChange(() => api('DELETE', `/prompts/${prompt.id}`), ['prompts']);
  const chat = useChange(() => api<{ data: ChatSession }>('POST', '/chats', { title: prompt.title.slice(0, 100), system: form.draft_system }), ['chats']);
  const error = save.error instanceof ApiError ? save.error : null;

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !remove.isSuccess && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })) });

  return (
    <>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <input aria-label="Title" className="min-w-0 flex-1 basis-72 rounded-plate border-0 bg-transparent px-1 font-narrow text-[clamp(1.6rem,1.3rem+1vw,2.25rem)] font-bold leading-tight hover:bg-sheet/60 focus:bg-sheet" maxLength={120} {...field('title')} />
        <div className="flex flex-wrap gap-2">
          <IconButton icon="trash" label="Delete prompt" onClick={() => setAsking('delete')} />
          <button type="button" className="btn" disabled={!dirty || save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => toast.say('Draft saved'), onError: toast.fail })}>{dirty ? 'Save draft' : 'Draft saved'}</button>
          <button type="button" className="btn btn-press" disabled={!draftIsNew || !form.draft_body.trim()} onClick={() => setAsking('publish')}>Publish version {prompt.latest_version + 1}</button>
        </div>
      </header>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.7fr)_minmax(17rem,1fr)]">
        <div className="sheet grid content-start gap-5 p-5">
          <Field label="Prompt" hint={<>Write <code>{'{{name}}'}</code> where something changes from one use to the next.</>} error={error?.field('draft_body')}>{(p) => <textarea {...p} className="field mono min-h-72" spellCheck={false} {...field('draft_body')} />}</Field>
          {places.length > 0 && <p className="-mt-2 flex flex-wrap items-center gap-1.5"><span className="hint">Filled in when it is used:</span>{places.map((x) => <span key={x} className="tag mono">{x}</span>)}</p>}
          <Field label="Rules for the model" hint="How it should behave, whatever the question is.">{(p) => <textarea {...p} className="field mono" rows={3} spellCheck={false} {...field('draft_system')} />}</Field>
          <div className="grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
            <Field label="Description" className="sm:col-span-2">{(p) => <input {...p} className="field" maxLength={300} {...field('description')} />}</Field>
            <Field label="Category">{(p) => <><input {...p} className="field" list="categories" maxLength={60} {...field('category')} /><datalist id="categories">{facets.data?.categories.map((c) => <option key={c.id}>{c.name}</option>)}</datalist></>}</Field>
            <Field label="Tags" hint="With commas between them." error={error?.field('tags')}>{(p) => <input {...p} className="field" {...field('tags')} />}</Field>
          </div>
          <button type="button" className="btn justify-self-start" disabled={chat.isPending} onClick={() => chat.mutate(undefined, { onSuccess: (r) => void navigate(`/chat/${r.data.id}`, { state: { text: form.draft_body } }), onError: toast.fail })}><Icon name="chat" size={16} />Try it in the chat</button>
        </div>

        <section aria-labelledby="versions" className="min-w-0">
          <h2 id="versions" className="mb-3">Versions</h2>
          {versions.length === 0 ? <p className="sheet p-5 text-ink-2">Not published yet. Workflows can use a prompt once it has a version. Published versions never change.</p> : (
            <ol className="relative">
              {/* The history is a line with a stop for every version. */}
              <span aria-hidden="true" className="absolute bottom-6 left-[0.55rem] top-6 w-2.5 bg-track" />
              {versions.map((v, i) => (
                <li key={v.number} className="relative pb-3 pl-9">
                  <span aria-hidden="true" className={cx('absolute left-0 top-3 size-7 rounded-full border-[3px] border-track', i === 0 ? 'bg-press' : 'bg-sheet')} />
                  <div className="sheet px-4 py-3">
                    <div className="flex items-baseline justify-between gap-2"><h3>Version {v.number}</h3><span className="hint">{ago(v.created_at)}</span></div>
                    <p className="break-words text-[0.9375rem]">{v.restored_from ? `Went back to version ${v.restored_from}` : v.note || <span className="text-ink-2">No note</span>}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <button type="button" className="btn btn-small" onClick={() => setCompare(v.number)}>Compare</button>
                      {i > 0 && <button type="button" className="btn btn-small btn-plain" disabled={dirty || restore.isPending} title={dirty ? 'Save or undo your changes first' : undefined} onClick={() => restore.mutate(v.number, { onSuccess: (p) => toast.say(`Version ${p.latest_version} has the text of version ${v.number}`), onError: toast.fail })}>Go back to this</button>}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {compare !== null && <Compare versions={versions} draft={form} first={compare} onClose={() => setCompare(null)} />}

      <Dialog open={asking === 'publish'} onClose={() => { setAsking(null); publish.reset(); }} title={`Publish version ${prompt.latest_version + 1}`}>
        <form onSubmit={(e) => { e.preventDefault(); publish.mutate(undefined, { onSuccess: (p) => { setAsking(null); setNote(''); toast.say(`Version ${p.latest_version} is published`); } }); }} className="grid gap-4">
          <p>Workflows that use “the newest version” will use it from their next run on.</p>
          <Field label="What changed? (optional)" error={publish.error ? messageOf(publish.error) : undefined}>{(p) => <input {...p} className="field" maxLength={200} autoFocus value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={() => setAsking(null)}>Cancel</button><button className="btn btn-press" disabled={publish.isPending}>Publish</button></div>
        </form>
      </Dialog>

      <Dialog open={asking === 'delete'} onClose={() => setAsking(null)} title="Delete this prompt?">
        <p>All its versions go too. Workflows that use it will not run until you choose another prompt there.</p>
        <div className="mt-5 flex justify-end gap-2"><button type="button" className="btn" onClick={() => setAsking(null)}>Keep it</button><button type="button" className="btn btn-bad" onClick={() => remove.mutate(undefined, { onSuccess: () => void navigate('/prompts'), onError: toast.fail })}>Delete</button></div>
      </Dialog>

      <Dialog open={blocker.state === 'blocked'} onClose={() => blocker.reset?.()} title="Save before you go?">
        <p>Your last changes to this prompt are not saved yet.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" className="btn btn-bad" onClick={() => blocker.proceed?.()}>Leave without saving</button><button type="button" className="btn btn-press" onClick={() => save.mutate(undefined, { onSuccess: () => blocker.proceed?.(), onError: (e) => { toast.fail(e); blocker.reset?.(); } })}>Save and go</button></div>
      </Dialog>
    </>
  );
}

function Compare({ versions, draft, first, onClose }: { versions: PromptVersion[]; draft: { draft_system: string; draft_body: string }; first: number; onClose: () => void }) {
  const [older, setOlder] = useState(String(versions.find((v) => v.number < first)?.number ?? first));
  const [newer, setNewer] = useState(versions.some((v) => v.number < first) ? String(first) : 'draft');
  const read = (key: string) => (key === 'draft' ? { system: draft.draft_system, body: draft.draft_body } : versions.find((v) => v.number === Number(key))!);
  const [a, b] = [read(older), read(newer)];
  const options = [<option key="draft" value="draft">Draft</option>, ...versions.map((v) => <option key={v.number} value={v.number}>Version {v.number}</option>)];

  return (
    <Dialog open onClose={onClose} title="Compare" wide>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select className="field !w-auto" aria-label="Before" value={older} onChange={(e) => setOlder(e.target.value)}>{options}</select>
        <span>to</span>
        <select className="field !w-auto" aria-label="After" value={newer} onChange={(e) => setNewer(e.target.value)}>{options}</select>
      </div>
      <Diff title="Prompt" before={a.body} after={b.body} />
      <Diff title="Rules for the model" before={a.system} after={b.system} />
    </Dialog>
  );
}

function Diff({ title, before, after }: { title: string; before: string; after: string }) {
  const pieces = useMemo(() => diffWords(before, after), [before, after]);
  return (
    <section className="mb-5">
      <h3 className="mb-1.5">{title}{before === after && <span className="hint font-sans font-normal"> is the same</span>}</h3>
      <p className="mono whitespace-pre-wrap break-words rounded-plate bg-sheet-2 p-4 leading-relaxed">
        {pieces.map((p, i) => p.kind === 'same' ? <span key={i}>{p.text}</span> : p.kind === 'added' ? <ins key={i} className="bg-good-soft decoration-good decoration-2">{p.text}</ins> : <del key={i} className="bg-bad-soft decoration-bad">{p.text}</del>)}
      </p>
    </section>
  );
}

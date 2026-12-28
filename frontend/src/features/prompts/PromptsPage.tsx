import { useDeferredValue, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '@/api/client';
import { useChange, useFacets, usePrompts, type PromptFilter } from '@/api/queries';
import type { Prompt } from '@/api/types';
import { Empty, IconButton, Loading, PageHead, Pager, Problem } from '@/ui';
import { ago, cx } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { useToast } from '@/ui/toast';

export function PromptsPage() {
  const [filter, setFilter] = useState<PromptFilter>({ q: '', category: null, tag: null, favorite: false, page: 1 });
  const change = (patch: PromptFilter) => setFilter((f) => ({ ...f, page: 1, ...patch }));
  const prompts = usePrompts({ ...filter, q: useDeferredValue(filter.q) });
  const facets = useFacets();
  const navigate = useNavigate();
  const toast = useToast();
  const create = useChange(() => api<{ data: Prompt }>('POST', '/prompts', { title: 'New prompt' }), ['prompts']);
  const star = useChange((p: Prompt) => api('PATCH', `/prompts/${p.id}`, { is_favorite: !p.is_favorite }), ['prompts', 'prompt']);
  const filtered = Boolean(filter.q || filter.category || filter.tag || filter.favorite);
  const chip = (on: boolean) => cx('tag min-h-8', on && '!bg-press !text-press-ink');

  return (
    <>
      <PageHead title="Prompts" actions={<button type="button" className="btn btn-press" disabled={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: (r) => void navigate(`/prompts/${r.data.id}`), onError: toast.fail })}><Icon name="plus" size={18} />New prompt</button>}>
        Write a question once, use it in workflows and in the chat, and keep every version.
      </PageHead>

      <div className="mb-5 grid gap-3">
        <div className="flex flex-wrap gap-2">
          <input className="field max-w-sm flex-1 basis-60" type="search" aria-label="Search prompts" placeholder="Search in titles and texts" value={filter.q} onChange={(e) => change({ q: e.target.value })} />
          <select className="field !w-auto" aria-label="Category" value={filter.category ?? ''} onChange={(e) => change({ category: Number(e.target.value) || null })}>
            <option value="">Every category</option>{facets.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.prompts_count})</option>)}
          </select>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tags">
          <button type="button" aria-pressed={filter.favorite} className={chip(Boolean(filter.favorite))} onClick={() => change({ favorite: !filter.favorite })}><Icon name="star" size={14} />Favorites</button>
          {facets.data?.tags.map((t) => <button key={t.id} type="button" aria-pressed={filter.tag === t.name} className={chip(filter.tag === t.name)} onClick={() => change({ tag: filter.tag === t.name ? null : t.name })}>{t.name}</button>)}
        </div>
      </div>

      {prompts.error && <Problem error={prompts.error} retry={() => prompts.refetch()} />}
      {prompts.isPending && <Loading />}
      {prompts.data?.data.length === 0 && <div className="sheet"><Empty title={filtered ? 'No prompt matches' : 'No prompts yet'}>{filtered ? 'Try another word or take away a filter.' : 'Start with a question you often ask an AI model.'}</Empty></div>}
      {Boolean(prompts.data?.data.length) && (
        <ul className={cx('sheet divide-y divide-line', prompts.isPlaceholderData && 'opacity-60')}>
          {prompts.data!.data.map((p) => (
            <li key={p.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 px-2 py-3 md:grid-cols-[auto_minmax(0,17rem)_minmax(0,1fr)_auto] md:items-start md:gap-x-4">
              <IconButton icon="star" small label={p.is_favorite ? `Remove ${p.title} from the favorites` : `Add ${p.title} to the favorites`} aria-pressed={p.is_favorite} className={p.is_favorite ? '[&_path]:fill-press' : 'text-ink-2'} onClick={() => star.mutate(p, { onError: toast.fail })} />
              <div className="min-w-0">
                <h2 className="text-lg"><Link to={`/prompts/${p.id}`} className="no-underline hover:underline">{p.title}</Link></h2>
                <p className="text-sm text-ink-2">{[p.category, ...p.tags].filter(Boolean).join(', ')}</p>
              </div>
              <p className="mono line-clamp-3 min-w-0 whitespace-pre-line break-words text-ink-2 max-md:col-start-2">{p.draft_body || 'Nothing written yet'}</p>
              <p className="pr-3 text-sm max-md:col-start-2 md:text-right">{p.latest_version ? `Version ${p.latest_version}` : 'Draft'}<span className="block text-ink-2 max-md:ml-2 max-md:inline">{ago(p.updated_at)}</span></p>
            </li>
          ))}
        </ul>
      )}
      <Pager page={filter.page ?? 1} last={prompts.data?.meta.last_page ?? 1} onPage={(page) => change({ page })} />
    </>
  );
}

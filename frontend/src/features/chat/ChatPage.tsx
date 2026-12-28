import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { api, stream } from '@/api/client';
import { useChange, useChat, useChats, useMeta, usePrompts, type FullChat } from '@/api/queries';
import type { ChatMessage, ChatSession, Prompt } from '@/api/types';
import { useUser } from '@/app/session';
import { Dialog, Field, IconButton, Loading, Problem } from '@/ui';
import { ago, cx, number } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { useToast } from '@/ui/toast';
import { placesIn } from '@/workflow/template';

export function ChatPage() {
  const id = Number(useParams().id) || null;
  const chats = useChats();
  const navigate = useNavigate();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const create = useChange(() => api<{ data: ChatSession }>('POST', '/chats', {}), ['chats']);
  const remove = useChange((chat: number) => api('DELETE', `/chats/${chat}`), ['chats']);
  const make = () => create.mutate(undefined, { onSuccess: (r) => { setOpen(false); void navigate(`/chat/${r.data.id}`); }, onError: toast.fail });

  return (
    <div className="grid h-full md:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className={cx('min-h-0 grid-rows-[auto_1fr] border-track bg-sheet-2 md:grid md:border-r-2', open ? 'absolute inset-0 top-14 z-20 grid' : 'hidden')}>
        <div className="flex gap-2 p-3">
          <button type="button" className="btn btn-press flex-1" disabled={create.isPending} onClick={make}><Icon name="plus" size={16} />New chat</button>
          <IconButton icon="close" label="Close the list" className="md:hidden" onClick={() => setOpen(false)} />
        </div>
        <nav aria-label="Chats" className="overflow-y-auto pb-4">
          {chats.error && <Problem error={chats.error} retry={() => chats.refetch()} />}
          {chats.isPending && <Loading className="px-3" />}
          <ul>
            {chats.data?.data.map((c) => (
              <li key={c.id} className={cx('group flex items-center border-l-6 pr-1', c.id === id ? 'border-press bg-sheet' : 'border-transparent')}>
                <Link to={`/chat/${c.id}`} onClick={() => setOpen(false)} aria-current={c.id === id ? 'page' : undefined} className="min-w-0 flex-1 px-3 py-2 no-underline"><span className="block truncate font-medium">{c.title}</span><span className="hint">{ago(c.updated_at)}</span></Link>
                <IconButton icon="trash" small label={`Delete the chat ${c.title}`} className="md:opacity-0 md:focus-visible:opacity-100 md:group-hover:opacity-100" onClick={() => remove.mutate(c.id, { onSuccess: () => { if (c.id === id) void navigate('/chat'); }, onError: toast.fail })} />
              </li>
            ))}
          </ul>
        </nav>
      </aside>
      {id ? <Conversation key={id} id={id} showList={() => setOpen(true)} /> : (
        <div className="tiles grid content-center justify-items-center gap-4 p-6 text-center">
          <h1>Ask something</h1>
          <p className="max-w-[44ch]">Try a question here before you build it into a workflow. Every chat keeps its history.</p>
          <div className="flex gap-2"><button type="button" className="btn btn-press" onClick={make}>New chat</button><button type="button" className="btn bg-sheet md:hidden" onClick={() => setOpen(true)}>Older chats</button></div>
        </div>
      )}
    </div>
  );
}

function Conversation({ id, showList }: { id: number; showList: () => void }) {
  const chat = useChat(id);
  const meta = useMeta();
  const client = useQueryClient();
  const toast = useToast();
  const user = useUser();
  const passed = useLocation().state as { text?: string } | null;
  const [text, setText] = useState(passed?.text ?? '');
  const [live, setLive] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [rules, setRules] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const update = useChange((patch: Partial<ChatSession>) => api('PATCH', `/chats/${id}`, patch), ['chat', 'chats']);

  useEffect(() => () => abort.current?.abort(), []);
  // Follow the answer, unless the person scrolled up to read.
  useEffect(() => { if (stick.current) end.current?.scrollIntoView({ block: 'end' }); }, [chat.data?.messages.length, live]);

  const change = (edit: (old: FullChat) => FullChat) => client.setQueryData<FullChat>(['chat', id], (old) => old && edit(old));

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const content = text.trim();
    if (!content || live !== null) return;
    setText('');
    setLive('');
    stick.current = true;
    abort.current = new AbortController();
    let answer = '';
    let accepted = false;
    try {
      await stream(`/chats/${id}/messages`, { content }, (event, data) => {
        if (event === 'message') {
          accepted = true;
          change((old) => ({ ...old, messages: [...old.messages, data as ChatMessage] }));
        } else if (event === 'text') setLive(answer += (data as { text: string }).text);
        else {
          const done = data as { message: ChatMessage; chat: ChatSession };
          change((old) => ({ ...old, ...done.chat, messages: [...old.messages, done.message] }));
        }
      }, abort.current.signal);
    } catch (error) {
      const stopped = error instanceof DOMException && error.name === 'AbortError';
      if (!stopped) toast.fail(error);
      if (!accepted) setText(content);
      else if (!stopped) void client.invalidateQueries({ queryKey: ['chat', id] });
    } finally {
      setLive(null);
      for (const list of ['chats', 'usage', 'ai-key', 'notices']) void client.invalidateQueries({ queryKey: [list] });
    }
  };

  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) void send(e as unknown as FormEvent);
  };

  if (chat.error) return <div className="p-6"><Problem error={chat.error} retry={() => chat.refetch()} /></div>;
  if (!chat.data) return <div className="p-6"><Loading /></div>;
  const { messages } = chat.data;

  return (
    <section className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)_auto]" aria-label={chat.data.title}>
      <header className="flex items-center gap-2 border-b-2 border-track bg-sheet px-3 py-2 md:px-6">
        <IconButton icon="left" label="All chats" className="md:hidden" onClick={showList} />
        <h1 className="min-w-0 flex-1 truncate text-xl">{chat.data.title}</h1>
        <select className="field !w-auto max-md:max-w-32" aria-label="Model" value={chat.data.model} onChange={(e) => update.mutate({ model: e.target.value }, { onError: toast.fail })}>{meta.data?.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
        <button type="button" className="btn" onClick={() => setRules(true)}>Rules</button>
      </header>

      <div className="tiles overflow-y-auto" onScroll={(e) => { const box = e.currentTarget; stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80; }}>
        <ol className="mx-auto grid max-w-3xl gap-4 px-4 py-6">
          {messages.length === 0 && live === null && <li className="py-10 text-center"><p className="text-lg">Hello {user.name}. What would you like to try?</p><button type="button" className="btn mt-4 bg-sheet" onClick={() => setPicking(true)}><Icon name="prompt" size={16} />Take a prompt from the library</button></li>}
          {messages.map((m) => <Message key={m.id} message={m} />)}
          {live !== null && <li className="max-w-[85%] justify-self-start whitespace-pre-wrap break-words rounded-plate border-l-6 border-bad bg-sheet px-4 py-3" aria-busy="true">{live || <span className="text-ink-2">Thinking…</span>}</li>}
        </ol>
        <div ref={end} />
      </div>

      <form onSubmit={send} className="border-t-2 border-track bg-sheet px-3 py-3 md:px-6">
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <IconButton icon="prompt" label="Take a prompt from the library" onClick={() => setPicking(true)} />
          <textarea className="field max-h-48 !min-h-10 flex-1" rows={Math.min(6, text.split('\n').length)} aria-label="Your message" placeholder="Your message. Shift and Enter for a new line." maxLength={12000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keys} />
          {live === null ? <button className="btn btn-press" disabled={!text.trim()}>Send</button> : <button type="button" className="btn btn-bad" onClick={() => abort.current?.abort()}><Icon name="stop" size={14} />Stop</button>}
        </div>
      </form>

      <Dialog open={rules} onClose={() => setRules(false)} title="Rules for this chat">
        <form onSubmit={(e) => { e.preventDefault(); update.mutate({ system: String(new FormData(e.currentTarget).get('system')) }, { onSuccess: () => { setRules(false); toast.say('Rules saved'); }, onError: toast.fail }); }} className="grid gap-4">
          <Field label="How should the model behave here?" hint="It counts from your next message on.">{(p) => <textarea {...p} name="system" className="field" rows={5} maxLength={10000} defaultValue={chat.data.system} />}</Field>
          <div className="flex justify-end"><button className="btn btn-press">Save</button></div>
        </form>
      </Dialog>
      {picking && <PickPrompt onClose={() => setPicking(false)} onPick={(t) => { setText(t); setPicking(false); }} />}
    </section>
  );
}

function Message({ message: m }: { message: ChatMessage }) {
  const mine = m.role === 'user';
  return (
    <li className={cx('max-w-[85%] min-w-0', mine ? 'justify-self-end' : 'justify-self-start')}>
      <div className={cx('whitespace-pre-wrap break-words rounded-plate px-4 py-3', mine ? 'bg-track text-[#f4f6f0]' : 'border-l-6 bg-sheet', !mine && (m.status === 'failed' ? 'border-bad' : 'border-track'))}>
        <span className="sr-only">{mine ? 'You: ' : 'Answer: '}</span>{m.content}
        {m.error && <p className="mt-1 font-semibold text-bad">{m.error}</p>}
      </div>
      {!mine && m.tokens !== null && <p className="mt-1 text-sm text-ink-2">{m.provider === 'demo' ? 'Demo answer' : 'OpenAI'}, {number(m.tokens)} tokens{m.status === 'cut_short' && ', cut short by the answer limit'}</p>}
    </li>
  );
}

function PickPrompt({ onClose, onPick }: { onClose: () => void; onPick: (text: string) => void }) {
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<Prompt | null>(null);
  const prompts = usePrompts({ q });
  const places = chosen ? placesIn(chosen.draft_body) : [];

  const fill = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    onPick(chosen!.draft_body.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (all, name: string) => String(form.get(name) || all)));
  };

  return (
    <Dialog open onClose={onClose} title={chosen ? chosen.title : 'Take a prompt'}>
      {chosen ? (
        <form onSubmit={fill} className="grid gap-4">
          {places.map((name, i) => <Field key={name} label={name}>{(p) => <textarea {...p} name={name} className="field !min-h-10" rows={1} autoFocus={i === 0} />}</Field>)}
          <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={() => setChosen(null)}>Back</button><button className="btn btn-press">Put it in the message</button></div>
        </form>
      ) : (
        <>
          <input className="field mb-3" type="search" aria-label="Search prompts" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          {prompts.error && <Problem error={prompts.error} />}
          <ul className="divide-y divide-line">{prompts.data?.data.filter((p) => p.draft_body).map((p) => <li key={p.id}><button type="button" className="w-full px-2 py-2.5 text-left hover:bg-sheet-2" onClick={() => (placesIn(p.draft_body).length ? setChosen(p) : onPick(p.draft_body))}><span className="block font-semibold">{p.title}</span><span className="hint">{p.description}</span></button></li>)}</ul>
          {prompts.data?.data.length === 0 && <p className="text-ink-2">No prompt found.</p>}
        </>
      )}
    </Dialog>
  );
}

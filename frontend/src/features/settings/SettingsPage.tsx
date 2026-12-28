import { useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError } from '@/api/client';
import { useAiKey, useChange, useConnections, useMeta } from '@/api/queries';
import type { AiKeyStatus, Connection, Settings, User } from '@/api/types';
import { useSession, useUser } from '@/app/session';
import { Check, CopyBox, Dialog, Field, IconButton, Loading, messageOf, PageHead, Problem } from '@/ui';
import { ago, day, number } from '@/ui/format';
import { useToast } from '@/ui/toast';

export function SettingsPage() {
  return (
    <>
      <PageHead title="Settings" />
      <div className="grid max-w-4xl gap-4">
        <Ai />
        <N8n />
        <Notices />
        <Account />
        {import.meta.env.VITE_DEMO && <Demo />}
      </div>
    </>
  );
}

function Part({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section className="sheet grid gap-x-10 gap-y-4 p-5 md:grid-cols-[14rem_minmax(0,1fr)] md:p-6">
      <div><h2>{title}</h2>{intro && <p className="mt-1 text-[0.9375rem] text-ink-2">{intro}</p>}</div>
      <div className="grid min-w-0 content-start gap-5">{children}</div>
    </section>
  );
}

function useSaveUser() {
  const { setUser } = useSession();
  const toast = useToast();
  const save = useChange((change: { name?: string; settings?: Partial<Settings> }) => api<{ data: User }>('PATCH', '/me', change).then((r) => setUser(r.data)), ['ai-key']);
  return { error: save.error, save: (change: { name?: string; settings?: Partial<Settings> }) => save.mutate(change, { onSuccess: () => toast.say('Saved'), onError: toast.fail }) };
}

function Ai() {
  const key = useAiKey();
  const meta = useMeta();
  const user = useUser();
  const toast = useToast();
  const { save } = useSaveUser();
  const touches = ['ai-key', 'usage'];
  const put = useChange((value: string) => api<{ data: AiKeyStatus }>('PUT', '/ai-key', { key: value }), touches);
  const check = useChange(() => api('POST', '/ai-key/check'), touches);
  const remove = useChange(() => api('DELETE', '/ai-key'), touches);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    put.mutate(String(new FormData(form).get('key')), { onSuccess: () => { form.reset(); toast.say('Key saved'); } });
  };

  return (
    <Part title="AI" intro="Which model answers, and how much it may use in a day.">
      {key.error && <Problem error={key.error} />}
      {key.isPending && <Loading rows={2} />}
      {key.data && (
        <>
          <p className="flex items-center gap-2.5 font-semibold"><span className="size-4 rounded-full border-2 border-track" style={{ background: key.data.provider === 'openai' ? 'var(--good)' : 'var(--press)' }} />{key.data.provider === 'openai' ? (key.data.own_key ? `OpenAI answers, with your key that ends in ${key.data.own_key.last_four}` : 'OpenAI answers, with the key of this server') : 'Demo answers are on. No AI model is called.'}</p>
          {key.data.own_key ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn" disabled={check.isPending} onClick={() => check.mutate(undefined, { onSuccess: () => toast.say('The key works'), onError: toast.fail })}>{check.isPending ? 'Checking…' : 'Check the key'}</button>
              <button type="button" className="btn btn-bad" onClick={() => remove.mutate(undefined, { onSuccess: () => toast.say('Key removed'), onError: toast.fail })}>Remove it</button>
              <span className="hint">{key.data.own_key.checked_at ? `Worked ${ago(key.data.own_key.checked_at)}` : 'A check uses a few tokens.'}</span>
            </div>
          ) : (
            <form onSubmit={submit} className="grid gap-3" autoComplete="off">
              <Field label="OpenAI key" error={put.error ? (put.error instanceof ApiError && put.error.field('key')) || messageOf(put.error) : undefined} hint="Stored encrypted. It is never shown again, not even to you.">{(p) => <input {...p} name="key" type="password" className="field mono" placeholder="sk-…" required autoComplete="off" />}</Field>
              <button className="btn justify-self-start" disabled={put.isPending}>Save key</button>
            </form>
          )}
          <Field label="Usual model" hint={meta.data && `US dollars per million tokens, in and out, on ${day(meta.data.prices_checked_on, { day: 'numeric', month: 'long', year: 'numeric' })}: ${meta.data.models.map((m) => `${m.label} ${m.input} and ${m.output}`).join(', ')}.`}>
            {(p) => <select {...p} className="field max-w-xs" value={user.settings.default_model} onChange={(e) => save({ settings: { default_model: e.target.value } })}>{meta.data?.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>}
          </Field>
          <form onSubmit={(e) => { e.preventDefault(); save({ settings: { daily_token_limit: Number(new FormData(e.currentTarget).get('limit')) } }); }}>
            <Field label="Most tokens in one day" hint={`${number(key.data.tokens_today)} used today. You get a warning at 80 percent, and AI stops at the limit until midnight UTC.`}>
              {(p) => <span className="flex max-w-xs gap-2"><input {...p} name="limit" type="number" min={0} max={meta.data?.max_daily_token_limit} step={1000} className="field" defaultValue={user.settings.daily_token_limit} key={user.settings.daily_token_limit} /><button className="btn">Save</button></span>}
            </Field>
          </form>
        </>
      )}
    </Part>
  );
}

function N8n() {
  const connections = useConnections();
  const toast = useToast();
  const [secret, setSecret] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const add = useChange((body: Record<string, unknown>) => api<{ data: Connection }>('POST', '/connections', body), ['connections']);
  const test = useChange((id: number) => api('POST', `/connections/${id}/test`), ['connections']);
  const remove = useChange((id: number) => api('DELETE', `/connections/${id}`), ['connections']);
  const error = add.error instanceof ApiError ? add.error : null;

  return (
    <Part title="n8n" intro="Webhook addresses of n8n workflows that yours can start.">
      {connections.error && <Problem error={connections.error} />}
      {connections.data && connections.data.length > 0 && (
        <ul className="divide-y divide-line border-y border-line">
          {connections.data.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
              <span className="min-w-0 flex-1 basis-44"><span className="block font-semibold">{c.name}</span><span className="hint block truncate">{c.host}, {c.last_ok_at ? `worked ${ago(c.last_ok_at)}` : 'not used yet'}</span></span>
              <button type="button" className="btn btn-small" disabled={test.isPending} title="Starts the n8n workflow once, with a small test message" onClick={() => test.mutate(c.id, { onSuccess: () => toast.say('n8n accepted the test message'), onError: toast.fail })}>Send a test</button>
              <IconButton icon="trash" small label={`Remove ${c.name}`} onClick={() => remove.mutate(c.id, { onError: toast.fail })} />
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); add.mutate(Object.fromEntries(new FormData(e.currentTarget)), { onSuccess: (r) => { setAdding(false); setSecret(r.data.secret!); } }); }}>
          <Field label="Name" error={error?.field('name')}>{(p) => <input {...p} name="name" className="field" required maxLength={80} autoFocus />}</Field>
          <Field label="Webhook address" error={error?.field('url') ?? (add.error && !error?.field('name') ? messageOf(add.error) : undefined)} hint="From the Webhook node in n8n. It is stored encrypted, because it works like a password.">{(p) => <input {...p} name="url" type="url" className="field" placeholder="https://…/webhook/…" required />}</Field>
          <div className="flex gap-2"><button className="btn" disabled={add.isPending}>Add connection</button><button type="button" className="btn btn-plain" onClick={() => { setAdding(false); add.reset(); }}>Cancel</button></div>
        </form>
      ) : <button type="button" className="btn justify-self-start" onClick={() => setAdding(true)}>Add a connection</button>}

      <Dialog open={secret !== null} onClose={() => setSecret(null)} title="Copy the secret now">
        <p className="mb-3">Every message to n8n is signed with it. Put it in the workflow there if you want to check that a message really comes from here. It will not be shown again.</p>
        <CopyBox label="Signing secret" text={secret ?? ''} />
        <div className="mt-5 flex justify-end"><button type="button" className="btn btn-press" onClick={() => setSecret(null)}>I have it</button></div>
      </Dialog>
    </Part>
  );
}

function Notices() {
  const user = useUser();
  const { save } = useSaveUser();
  return (
    <Part title="Notifications" intro="Failed runs and usage warnings are always reported.">
      <Check label="Tell me when a run finishes well, too" checked={user.settings.notify_on_success} onChange={(e) => save({ settings: { notify_on_success: e.target.checked } })} />
    </Part>
  );
}

function Account() {
  const user = useUser();
  const { signOut } = useSession();
  const { save } = useSaveUser();
  const toast = useToast();
  const [leaving, setLeaving] = useState(false);
  const password = useChange((body: Record<string, unknown>) => api('PUT', '/me/password', body), []);
  const remove = useChange((body: Record<string, unknown>) => api('DELETE', '/me', body), []);
  const error = password.error instanceof ApiError ? password.error : null;
  const first = (e: unknown, field: string) => (e instanceof ApiError ? e.field(field) ?? e.message : e ? messageOf(e) : undefined);

  return (
    <Part title="Account" intro={user.email}>
      <form onSubmit={(e) => { e.preventDefault(); save({ name: String(new FormData(e.currentTarget).get('name')) }); }}>
        <Field label="Name">{(p) => <span className="flex max-w-sm gap-2"><input {...p} name="name" className="field" defaultValue={user.name} maxLength={80} required autoComplete="name" /><button className="btn">Save</button></span>}</Field>
      </form>
      <form className="grid max-w-sm gap-3 border-t border-line pt-5" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; password.mutate(Object.fromEntries(new FormData(form)), { onSuccess: () => { form.reset(); toast.say('Password changed. Other devices are signed out.'); } }); }}>
        <Field label="Current password" error={error?.field('current_password') ?? (error && !error.field('password') ? error.message : undefined)}>{(p) => <input {...p} name="current_password" type="password" className="field" required autoComplete="current-password" />}</Field>
        <Field label="New password" hint="At least 10 characters." error={error?.field('password')}>{(p) => <input {...p} name="password" type="password" className="field" required minLength={10} autoComplete="new-password" />}</Field>
        <button className="btn justify-self-start" disabled={password.isPending}>Change password</button>
      </form>
      <div className="border-t border-line pt-5"><button type="button" className="btn btn-bad" onClick={() => setLeaving(true)}>Delete account</button></div>
      <Dialog open={leaving} onClose={() => { setLeaving(false); remove.reset(); }} title="Delete your account?">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); remove.mutate(Object.fromEntries(new FormData(e.currentTarget)), { onSuccess: () => void signOut() }); }}>
          <p>Your workflows, runs, prompts, chats and keys are deleted at once and cannot be brought back.</p>
          <Field label="Your password" error={first(remove.error, 'password')}>{(p) => <input {...p} name="password" type="password" className="field" required={!import.meta.env.VITE_DEMO} autoComplete="current-password" />}</Field>
          <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={() => setLeaving(false)}>Keep it</button><button className="btn btn-bad" disabled={remove.isPending}>Delete for good</button></div>
        </form>
      </Dialog>
    </Part>
  );
}

function Demo() {
  return (
    <Part title="This demo" intro="Everything here lives in this browser only.">
      <p>The screens are the real ones. In place of the Laravel server, a small stand-in answers from inside this page, with sample data. AI answers, web calls and n8n are stand-ins as well.</p>
      <button type="button" className="btn justify-self-start" onClick={async () => { (await import('@/demo/server')).resetDemo(); window.location.reload(); }}>Start the demo again</button>
    </Part>
  );
}

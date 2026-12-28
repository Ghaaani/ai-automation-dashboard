import { useMutation } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '@/api/client';
import { useMeta } from '@/api/queries';
import type { StepStatus } from '@/api/types';
import { useSession, type SignIn } from '@/app/session';
import { Wordmark } from '@/app/Shell';
import { useShift } from '@/app/shift';
import { Check, Field, IconButton, messageOf } from '@/ui';
import { trackPath } from '@/workflow/track';

export function LoginPage() {
  const { signIn } = useSession();
  const meta = useMeta();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [remember, setRemember] = useState(false);
  const [shift, turn] = useShift();
  const demo = Boolean(import.meta.env.VITE_DEMO);

  const send = useMutation({
    mutationFn: (form: Record<string, unknown>) => api<SignIn>('POST', `/auth/${mode}`, form),
    onSuccess: (answer) => signIn(answer, remember),
  });
  const error = send.error instanceof ApiError ? send.error : null;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!send.isPending) send.mutate({ ...Object.fromEntries(new FormData(e.currentTarget)), remember });
  };

  return (
    <div className="tiles grid min-h-dvh content-between lg:grid-cols-[1.25fr_1fr] lg:content-stretch">
      <section className="flex min-w-0 flex-col justify-between gap-6 px-5 pt-5 lg:p-10">
        <div className="flex items-start justify-between">
          <Wordmark />
          <IconButton icon={shift === 'day' ? 'moon' : 'sun'} label={shift === 'day' ? 'Night shift (dark)' : 'Day shift (light)'} onClick={turn} />
        </div>
        <div>
          <h1 className="max-w-[13ch] text-[clamp(2.25rem,1.4rem+3.6vw,4.5rem)] leading-[0.98]">Set the route. Watch it run.</h1>
          <p className="mt-4 max-w-[44ch] text-lg">Draw a workflow from AI steps, questions and web calls. Start it, and follow every step while it happens.</p>
        </div>
        <SignalPlan />
      </section>

      <section className="flex items-center border-track bg-sheet px-5 py-10 max-lg:mt-6 max-lg:border-t-2 lg:border-l-2 lg:px-12">
        <form onSubmit={submit} className="mx-auto grid w-full max-w-sm gap-4" noValidate>
          <h2 className="text-[1.75rem]">{mode === 'login' ? 'Sign in' : 'Create an account'}</h2>
          {error && Object.keys(error.errors).length === 0 && <p role="alert" className="rounded-plate bg-bad-soft px-3 py-2 font-medium">{messageOf(error)}</p>}
          {send.error && !error && <p role="alert">{messageOf(send.error)}</p>}
          {mode === 'register' && <Field label="Name" error={error?.field('name')}>{(p) => <input {...p} name="name" className="field" autoComplete="name" required />}</Field>}
          <Field label="Email" error={error?.field('email')}>{(p) => <input {...p} name="email" type="email" className="field" autoComplete="email" required defaultValue={demo ? 'demo@example.com' : ''} />}</Field>
          <Field label="Password" error={error?.field('password')} hint={mode === 'register' ? 'At least 10 characters.' : undefined}>
            {(p) => <input {...p} name="password" type="password" className="field" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />}
          </Field>
          {mode === 'login' && !demo && <Check label="Keep me signed in on this device" checked={remember} onChange={(e) => setRemember(e.target.checked)} />}
          <button className="btn btn-press mt-1" disabled={send.isPending}>{send.isPending ? 'One moment…' : demo ? 'Open the demo' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
          {demo && <p className="hint">This is a demo in your browser. It needs no account, so leave the password empty.</p>}
          {!demo && meta.data?.registration_open !== false && (
            <p className="text-ink-2">
              {mode === 'login' ? 'New here?' : 'Already have an account?'}{' '}
              <button type="button" className="font-semibold text-ink underline underline-offset-4" onClick={() => { send.reset(); setMode(mode === 'login' ? 'register' : 'login'); }}>
                {mode === 'login' ? 'Create an account' : 'Sign in'}
              </button>
            </p>
          )}
        </form>
      </section>
    </div>
  );
}

const STOPS = [
  { id: 'a', x: 40, y: 100, name: 'Message' }, { id: 'b', x: 220, y: 100, name: 'AI sorts it' }, { id: 'c', x: 390, y: 100, name: 'Urgent?' },
  { id: 'd', x: 560, y: 40, name: 'Alert me' }, { id: 'e', x: 560, y: 160, name: 'Draft a reply' }, { id: 'f', x: 720, y: 100, name: 'Done' },
];
const LINES = [['a', 'b'], ['b', 'c'], ['c', 'd'], ['c', 'e'], ['d', 'f'], ['e', 'f']] as const;

/** A small plan that sets one route after the other, the way the real canvas does during a run. */
function SignalPlan() {
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return setBeat(4);
    const timer = setInterval(() => setBeat((b) => (b + 1) % 14), 850);
    return () => clearInterval(timer);
  }, []);

  const route = beat < 7 ? ['a', 'b', 'c', 'd', 'f'] : ['a', 'b', 'c', 'e', 'f'];
  const here = beat % 7;
  const state = (id: string): StepStatus => {
    const at = route.indexOf(id);
    return at < 0 || at > here ? 'pending' : at === here ? 'running' : 'succeeded';
  };
  const at = Object.fromEntries(STOPS.map((s) => [s.id, s]));

  return (
    <svg viewBox="0 0 770 216" className="w-full" role="img" aria-label="A workflow: a message arrives, AI sorts it, urgent ones alert you, the others get a reply draft">
      {LINES.map(([a, b]) => <path key={a + b} className="track-bed" d={trackPath(at[a]!.x, at[a]!.y, at[b]!.x, at[b]!.y)} />)}
      {LINES.map(([a, b]) => <path key={a + b} className="track-lamps" d={trackPath(at[a]!.x, at[a]!.y, at[b]!.x, at[b]!.y)} />)}
      {LINES.filter(([a, b]) => state(a) === 'succeeded' && state(b) !== 'pending').map(([a, b]) => (
        <path key={`${beat < 7}${a}${b}`} className={`track-light ${state(b) === 'running' ? 'is-busy' : ''}`} d={trackPath(at[a]!.x, at[a]!.y, at[b]!.x, at[b]!.y)} />
      ))}
      {STOPS.map((s) => (
        <g key={s.id}>
          <circle cx={s.x} cy={s.y} r="13" fill={state(s.id) === 'succeeded' ? 'var(--lamp)' : state(s.id) === 'running' ? 'var(--busy)' : 'var(--sheet)'} stroke="var(--track)" strokeWidth="5" />
          <text x={s.x} y={s.y + 38} textAnchor="middle" fill="var(--ink)" fontSize="18" fontWeight="650" fontFamily="var(--font-narrow)">{s.name}</text>
        </g>
      ))}
    </svg>
  );
}

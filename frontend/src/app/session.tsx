import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setToken, whenSignedOut } from '@/api/client';
import { queryClient } from '@/api/queries';
import type { User } from '@/api/types';

const STORE = 'aad-session';
interface Saved { token: string; expires_at: string }
export interface SignIn extends Saved { user: User }

interface Session {
  user: User | null;
  /** True until we know whether the saved token still works. */
  checking: boolean;
  signIn: (answer: SignIn, remember: boolean) => void;
  signOut: () => Promise<void>;
  setUser: (user: User) => void;
}

const Context = createContext<Session | null>(null);
export function useSession(): Session {
  const session = use(Context);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}
export function useUser(): User {
  return useSession().user!;
}

function read(): Saved | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE) ?? localStorage.getItem(STORE) ?? 'null') as Saved | null;
    return saved && Date.parse(saved.expires_at) > Date.now() ? saved : null;
  } catch {
    return null;
  }
}

/** sessionStorage forgets the token when the tab closes. "Keep me signed in" uses localStorage instead. */
function write(saved: Saved | null, remember = false) {
  try {
    sessionStorage.removeItem(STORE);
    localStorage.removeItem(STORE);
    if (saved) (remember ? localStorage : sessionStorage).setItem(STORE, JSON.stringify({ token: saved.token, expires_at: saved.expires_at }));
  } catch {
    // Without storage the sign-in lasts until the page is reloaded.
  }
}

export function SessionProvider({ children, initial }: { children: ReactNode; initial?: SignIn }) {
  const [saved] = useState(() => initial ?? read());
  const [user, setUser] = useState<User | null>(initial?.user ?? null);
  const [checking, setChecking] = useState(!initial && saved !== null);

  const forget = useCallback(() => {
    setToken(null);
    write(null);
    setUser(null);
    queryClient.clear();
  }, []);

  useEffect(() => {
    whenSignedOut(forget);
    if (initial) return setToken(initial.token);
    if (!saved) return;
    setToken(saved.token);
    api<{ data: User }>('GET', '/me').then((r) => setUser(r.data)).catch(() => {}).finally(() => setChecking(false));
  }, [forget, initial, saved]);

  const session = useMemo<Session>(() => ({
    user, checking, setUser,
    signIn: (answer, remember) => {
      setToken(answer.token);
      write(answer, remember);
      queryClient.clear();
      setUser(answer.user);
    },
    signOut: async () => {
      await api('POST', '/auth/logout').catch(() => {});
      forget();
    },
  }), [user, checking, forget]);

  return <Context value={session}>{children}</Context>;
}

import { setTransport } from '@/api/client';
import type { SignIn } from '@/app/session';
import { demoServer, demoSignedIn, demoUser } from './server';

/** Puts the stand-in server in place and signs the visitor in, so there is something to see at once. */
export function startDemo(): SignIn | undefined {
  setTransport(demoServer);
  return demoSignedIn() ? { token: 'demo', expires_at: new Date(Date.now() + 86_400_000).toISOString(), user: demoUser() } : undefined;
}

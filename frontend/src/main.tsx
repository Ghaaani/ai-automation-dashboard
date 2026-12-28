import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import type { SignIn } from '@/app/session';
import './styles.css';

async function start() {
  let initial: SignIn | undefined;

  if (import.meta.env.VITE_DEMO) {
    const { startDemo } = await import('@/demo/start');
    initial = startDemo();
  }

  createRoot(document.getElementById('root')!).render(<StrictMode><App initial={initial} /></StrictMode>);
}

void start();

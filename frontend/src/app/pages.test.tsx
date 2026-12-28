import { render, screen, waitFor } from '@testing-library/react';
import { writeFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '@/api/queries';
import { resetDemo } from '@/demo/server';
import { startDemo } from '@/demo/start';
import { App } from './App';

/** Opens the whole app at an address, with the stand-in server behind it. */
function open(path: string) {
  window.history.pushState(null, '', path);
  return render(<App initial={startDemo()} />);
}

const PAGES: [string, RegExp][] = [
  ['/', /Sort customer messages/],
  ['/workflows', /Sort customer messages/],
  ['/runs', /Sort customer messages/],
  ['/prompts', /Version 1/],
  ['/usage', /Tokens per day/],
  ['/settings', /Demo answers are on/],
  ['/chat', /Ask something/],
  ['/workflows/1', /./],
  ['/workflows/1/history', /./],
  ['/workflows/1/webhook', /How to call it/],
  ['/prompts/1', /Versions/],
  ['/chat/1', /What can a workflow do/],
];

describe('every page opens', () => {
  beforeEach(() => { localStorage.clear(); resetDemo(); queryClient.clear(); });

  it.each(PAGES)('%s', async (path, words) => {
    const errors = vi.spyOn(console, 'error').mockClear().mockImplementation(() => {});
    const view = open(path);
    await waitFor(() => {
      expect(view.container.querySelector('main')).toBeTruthy();
      expect(screen.queryAllByLabelText('Loading')).toHaveLength(0);
    }, { timeout: 5000 });
    expect(view.container.querySelector('main')).toHaveTextContent(words);
    expect(screen.queryByText(/this page stopped working/i)).toBeNull();
    expect(errors.mock.calls.map((c) => c.map(String).join(' ').slice(0, 400)).filter((text) => !text.includes('act('))).toEqual([]);
    if (process.env.SNAP) writeFileSync(`${process.env.SNAP}/${path.replaceAll('/', '_')}.html`, document.body.innerHTML);
  });
});

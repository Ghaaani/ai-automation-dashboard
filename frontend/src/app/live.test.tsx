// @vitest-environment-options { "url": "http://127.0.0.1/" }
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from './App';

/**
 * The real screens with the real Laravel API. scripts/e2e.mjs starts the server and then this test,
 * with VITE_API_URL set. Without a server there is nothing to test, so it is skipped.
 */
const user = userEvent.setup();
const slow = { timeout: 9000 };
const go = async (name: string) => user.click((await screen.findAllByRole('link', { name }, slow))[0]!);
const calm = () => waitFor(() => { expect(screen.queryAllByLabelText('Loading')).toHaveLength(0); expect(screen.queryByText(/stopped working|cannot be reached|went wrong/i)).toBeNull(); }, slow);

describe.skipIf(!import.meta.env.VITE_API_URL)('the screens with the real API', () => {
  it('makes an account, builds from an example, runs it, and shows the result everywhere', async () => {
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Create an account' }, slow));
    await user.type(screen.getByLabelText('Name'), 'Live');
    await user.type(screen.getByLabelText('Email'), `live-${Date.now()}@example.com`);
    await user.type(screen.getByLabelText('Password'), 'a long enough one');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await go('Workflows');
    await user.click((await screen.findAllByRole('button', { name: 'New workflow' }, slow))[0]!);
    const dialog = await screen.findByRole('dialog', { name: /new workflow/i });
    await user.click(within(dialog).getByRole('button', { name: /make|create/i }));
    await waitFor(() => expect(screen.getByLabelText('Name of the workflow')).toHaveValue('Sort customer messages'), slow);
    await user.click(await screen.findByRole('button', { name: 'Run' }));
    await user.click(await screen.findByRole('button', { name: 'Start the run' }, slow));
    await screen.findByRole('button', { name: 'Run again' }, { timeout: 15_000 });
    expect(screen.getByLabelText('Log lines')).toHaveTextContent(/Run started by you/);
    expect(screen.getAllByText('Done').length).toBeGreaterThan(0);

    await go('Runs');
    await screen.findAllByText('Sort customer messages', {}, slow);
    await calm();

    await go('Prompts');
    await user.click((await screen.findAllByRole('button', { name: 'New prompt' }, slow))[0]!);
    await user.type(await screen.findByLabelText('Prompt', {}, slow), 'Say hello to {{}{{}name}}.');
    await user.click(await screen.findByRole('button', { name: 'Publish version 1' }));
    await user.click(await screen.findByRole('button', { name: 'Publish' }));
    await screen.findByRole('heading', { name: 'Version 1' }, slow);

    await go('Chat');
    await user.click((await screen.findAllByRole('button', { name: 'New chat' }, slow))[0]!);
    await user.type(await screen.findByLabelText('Your message', {}, slow), 'Hello there{Enter}');
    await screen.findByText(/Demo answer,.*tokens/, {}, slow);

    await go('Usage');
    await screen.findByText('Tokens per day', {}, slow);
    await calm();
    await go('Settings');
    await screen.findByText(/Demo answers are on/, {}, slow);
    await calm();
    await go('Overview');
    await screen.findAllByText('Sort customer messages', {}, slow);
    await calm();

    await user.click(screen.getAllByRole('button', { name: 'Sign out' })[0]!);
    await screen.findByRole('button', { name: 'Sign in' }, slow);
  }, 60_000);
});

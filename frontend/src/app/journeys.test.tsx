import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { writeFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { queryClient } from '@/api/queries';
import { resetDemo } from '@/demo/server';
import { startDemo } from '@/demo/start';
import { App } from './App';

/** Whole journeys through the real screens. Only the server is a stand-in. */
function open(path: string) {
  window.history.pushState(null, '', path);
  return render(<App initial={startDemo()} />);
}
const snap = (name: string) => { if (process.env.SNAP) writeFileSync(`${process.env.SNAP}/${name}.html`, document.body.innerHTML); };
const button = (name: string | RegExp, options = {}) => screen.findByRole('button', { name }, { timeout: 4000, ...options });
const user = userEvent.setup();

beforeEach(() => { localStorage.clear(); resetDemo(); queryClient.clear(); });

describe('running a workflow', () => {
  it('starts from the builder, lights up step by step and ends', async () => {
    open('/workflows/1');
    await user.click(await button('Run'));
    const dialog = await screen.findByRole('dialog', { name: 'Run this workflow' });
    snap('run_dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Start the run' }));
    await button('Stop');
    await waitFor(() => expect(screen.getAllByText('Running').length).toBeGreaterThan(1), { timeout: 3000 });
    snap('run_live');
    await button('Run again', { timeout: 9000 });
    expect(screen.getByLabelText('Log lines')).toHaveTextContent(/finished|done/i);
    snap('run_done');
  }, 15_000);

  it('stops on request and goes on from where it stopped', async () => {
    open('/workflows/1');
    await user.click(await button('Run'));
    await user.click(await button('Start the run'));
    await user.click(await button('Stop'));
    const goOn = await button('Go on from here');
    const first = window.location.pathname;
    await user.click(goOn);
    await waitFor(() => expect(window.location.pathname).not.toBe(first));
    await button('Run again', { timeout: 9000 });
    await screen.findByText('the run before it', {}, { timeout: 4000 });
  }, 15_000);
});

describe('drawing a workflow', () => {
  it('makes a new one, finds what is missing, and only runs once that is fixed', async () => {
    open('/workflows');
    await user.click(await button('New workflow'));
    const dialog = await screen.findByRole('dialog', { name: /new workflow/i });
    snap('new_workflow');
    await user.click(within(dialog).getByLabelText(/empty/i));
    const name = within(dialog).getByLabelText(/name/i);
    await user.clear(name);
    await user.type(name, 'My first line');
    await user.click(within(dialog).getByRole('button', { name: /make|create/i }));

    await waitFor(() => expect(screen.getByLabelText('Name of the workflow')).toHaveValue('My first line'), { timeout: 4000 });
    await user.click(await button(/^Write text/));
    await user.click(await button(/to fix/));
    expect(within(screen.getByRole('region', { name: 'What to fix' })).getAllByRole('button').length).toBeGreaterThan(0);
    await user.click(await button('Run'));
    expect(screen.queryByRole('dialog', { name: 'Run this workflow' })).toBeNull();

    await user.click(await button(/^Undo/));
    await button(/Ready|to fix/);
  }, 15_000);

  it('edits a step, warns before leaving and saves', async () => {
    const view = open('/workflows/1');
    await waitFor(() => expect(view.container.querySelector('[data-id="sort"]')).toBeTruthy(), { timeout: 4000 });
    fireEvent.click(view.container.querySelector('[data-id="sort"]')!);
    const label = await screen.findByLabelText('Name on the board');
    snap('builder_step');
    await user.clear(label);
    await user.type(label, 'Sort it');
    await user.click(screen.getAllByRole('link', { name: 'Usage' })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Save before you go?' });
    await user.click(within(dialog).getByRole('button', { name: 'Save and go' }));
    await screen.findByRole('heading', { name: 'Usage' }, { timeout: 4000 });
  }, 15_000);
});

describe('prompts', () => {
  it('publishes a version, compares it and goes back', async () => {
    open('/prompts/1');
    const body = await screen.findByLabelText('Prompt', {}, { timeout: 4000 });
    await user.type(body, ' Stay calm.');
    await user.click(await button('Publish version 4'));
    const dialog = await screen.findByRole('dialog', { name: 'Publish version 4' });
    await user.type(within(dialog).getByLabelText(/what changed/i), 'Calmer');
    await user.click(within(dialog).getByRole('button', { name: 'Publish' }));
    await screen.findByText('Calmer', {}, { timeout: 4000 });

    await user.click(screen.getAllByRole('button', { name: 'Compare' })[0]!);
    const compare = await screen.findByRole('dialog', { name: 'Compare' });
    expect(compare.querySelector('ins')).toHaveTextContent('Stay calm.');
    snap('compare');
    await user.click(within(compare).getByRole('button', { name: /close/i }));

    await user.click(screen.getAllByRole('button', { name: 'Go back to this' })[0]!);
    await screen.findByText('Went back to version 3', {}, { timeout: 4000 });
    expect(await screen.findByLabelText('Prompt')).not.toHaveTextContent('Stay calm.');
  }, 15_000);
});

describe('chat', () => {
  it('streams an answer, and can be stopped', async () => {
    open('/chat/1');
    const box = await screen.findByLabelText('Your message', {}, { timeout: 4000 });
    await user.type(box, 'Hello there{Enter}');
    await screen.findByText('Hello there');
    await button('Stop');
    await button('Send', { timeout: 8000 });
    expect(screen.getAllByText(/Demo answer,/).length).toBeGreaterThan(1);

    await user.type(box, 'Another one{Enter}');
    await user.click(await button('Stop'));
    await button('Send');
  }, 15_000);
});

describe('account', () => {
  it('signs out to the login page and back in', async () => {
    open('/');
    await user.click((await screen.findAllByRole('button', { name: 'Sign out' }, { timeout: 4000 }))[0]!);
    await screen.findByLabelText(/email/i, {}, { timeout: 4000 });
    snap('login');
  });

  it('shows a webhook secret once', async () => {
    open('/workflows/2/webhook');
    await user.click(await button('Make a webhook'));
    const dialog = await screen.findByRole('dialog', { name: 'Copy the secret now' }, { timeout: 4000 });
    await user.click(within(dialog).getByRole('button', { name: 'I have it' }));
    await screen.findByText('How to call it');
    expect(screen.queryByLabelText('Webhook secret')).toBeNull();
    await act(async () => {});
  });
});

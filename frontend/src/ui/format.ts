import type { RunStatus, StepStatus, Trigger } from '@/api/types';

const LOCALE = 'en-GB';

export const STATUS: Record<RunStatus | StepStatus, string> = {
  pending: 'Not reached', queued: 'Queued', running: 'Running', waiting: 'Waiting', succeeded: 'Done', failed: 'Failed',
  skipped: 'Skipped', cancelled: 'Stopped', timed_out: 'Took too long',
};
export const TRIGGER: Record<Trigger, string> = { manual: 'By hand', webhook: 'Webhook', retry: 'Retry' };

export function duration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}

export const number = (n: number) => n.toLocaleString(LOCALE);

/** Costs arrive in millionths of a dollar. */
export function money(micros: number | null): string {
  if (micros === null) return 'No price known';
  const dollars = micros / 1e6;
  return dollars === 0 ? '$0' : dollars < 0.01 ? `$${dollars.toFixed(4)}` : `$${dollars.toFixed(2)}`;
}

export const clock = (iso: string) => new Date(iso).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
export const clockMs = (iso: string) => `${new Date(iso).toLocaleTimeString(LOCALE)}.${String(new Date(iso).getMilliseconds()).padStart(3, '0')}`;
export const dateTime = (iso: string) => new Date(iso).toLocaleString(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** For plain dates like 2026-12-28, which belong to no time zone. */
export const day = (date: string, style: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) => new Date(`${date}T12:00:00Z`).toLocaleDateString(LOCALE, { ...style, timeZone: 'UTC' });

export function ago(iso: string, now = Date.now()): string {
  const minutes = Math.round((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  if (minutes < 60 * 24 * 7) return `${Math.round(minutes / 1440)} d ago`;
  return new Date(iso).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' });
}

export const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

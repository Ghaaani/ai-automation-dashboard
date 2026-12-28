import { useState } from 'react';
import { number, plural } from './format';

interface Part { name: string; value: number; color: string }
export interface DayBar { day: string; parts: Part[] }

/** Bars per day, stacked when there is more than one part. Every bar can be reached with the keyboard. */
export function DayBars({ days, unit, dayLabel, height = 180 }: { days: DayBar[]; unit: string; dayLabel: (day: string) => string; height?: number }) {
  const [active, setActive] = useState<number | null>(null);
  const totals = days.map((d) => d.parts.reduce((n, p) => n + p.value, 0));
  const top = niceTop(Math.max(...totals, 1));
  const every = Math.ceil(days.length / 7);
  const shown = active === null ? null : days[active];
  const names = days[0]?.parts ?? [];

  return (
    <figure className="m-0">
      <div className="mb-3 flex min-h-6 flex-wrap items-center justify-between gap-x-4 text-sm">
        {names.length > 1 && <ul className="flex gap-4">{names.map((p) => <li key={p.name} className="flex items-center gap-1.5"><span className="size-3 rounded-[2px]" style={{ background: p.color }} />{p.name}</li>)}</ul>}
        <figcaption className="tabular-nums text-ink-2" aria-live="polite">
          {shown ? `${dayLabel(shown.day)}: ${names.length > 1 ? shown.parts.map((p) => `${number(p.value)} ${p.name.toLowerCase()}`).join(', ') : plural(shown.parts[0]!.value, unit)}` : `Highest: ${plural(Math.max(...totals), unit)}`}
        </figcaption>
      </div>
      <div className="relative" style={{ height }}>
        {[1, 0.5].map((f) => <div key={f} aria-hidden="true" className="absolute inset-x-0 border-t border-line" style={{ bottom: `${f * 100}%` }}><span className="absolute right-0 top-0.5 bg-sheet pl-1 text-xs tabular-nums text-ink-2">{number(top * f)}</span></div>)}
        <ul className="absolute inset-0 flex items-end gap-[2px] border-b-2 border-track pr-8" onPointerLeave={() => setActive(null)}>
          {days.map((d, i) => (
            <li key={d.day} className="flex h-full flex-1 items-end justify-center">
              <button type="button" className="flex h-full w-full cursor-default flex-col justify-end" aria-label={`${dayLabel(d.day)}: ${d.parts.map((p) => `${number(p.value)} ${names.length > 1 ? p.name : unit}`).join(', ')}`}
                onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}>
                <span className="mx-auto flex w-full max-w-7 flex-col-reverse justify-start gap-[2px] transition-opacity" style={{ height: `${(totals[i]! / top) * 100}%`, opacity: active === null || active === i ? 1 : 0.45 }}>
                  {d.parts.filter((p) => p.value > 0).map((p) => <span key={p.name} className="block w-full last:rounded-t-[3px]" style={{ background: p.color, flex: p.value }} />)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <ul aria-hidden="true" className="mt-1 flex gap-[2px] pr-8 text-xs text-ink-2">
        {days.map((d, i) => <li key={d.day} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">{i % every === 0 ? dayLabel(d.day) : ''}</li>)}
      </ul>
    </figure>
  );
}

/** The next round number above the highest bar, always even so that the middle line is a whole number. */
export function niceTop(max: number): number {
  const size = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 4, 5, 6, 8, 10].find((s) => s * size >= max)! * size;
  return Math.max(2, step % 2 ? step + 1 : step);
}

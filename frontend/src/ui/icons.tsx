import type { SVGProps } from 'react';
import type { StepType } from '@/api/types';

/** One small family of icons, drawn on a 20 by 20 grid with square ends like the lettering. */
const PATHS = {
  board: 'M3 4h14M3 10h14M3 16h14M7 2v4M13 8v4M6 14v4',
  flow: 'M2 15h5l5-10h6M12 15h6',
  runs: 'M5 3l11 7-11 7z',
  prompt: 'M4 3h12v14H4zM7 7h6M7 10h6M7 13h3',
  chat: 'M3 4h14v10H9l-4 3v-3H3z',
  usage: 'M4 17V9M10 17V3M16 17v-5',
  settings: 'M3 6h8M15 6h2M3 14h2M9 14h8M13 4v4M7 12v4',
  bell: 'M4 14h12l-1.5-2V8.5a4.5 4.5 0 0 0-9 0V12zM8.5 17h3',
  sun: 'M10 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM10 1.5v2M10 16.5v2M1.5 10h2M16.5 10h2M4 4l1.4 1.4M14.6 14.6 16 16M16 4l-1.4 1.4M5.4 14.6 4 16',
  moon: 'M16.5 12.5A7 7 0 0 1 7.5 3.5a7 7 0 1 0 9 9z',
  plus: 'M10 4v12M4 10h12',
  close: 'M5 5l10 10M15 5L5 15',
  check: 'M4 10.5l4 4 8-9',
  trash: 'M3 5h14M8 5V3h4v2M5 5l1 12h8l1-12',
  copy: 'M7 7h10v10H7zM3 13V3h10',
  undo: 'M7 4L3 8l4 4M3 8h9a4 4 0 0 1 0 8H8',
  redo: 'M13 4l4 4-4 4M17 8H8a4 4 0 0 0 0 8h4',
  star: 'M10 2.5l2.3 4.8 5.2.7-3.8 3.6.9 5.2-4.6-2.5-4.6 2.5.9-5.2L2.5 8l5.2-.7z',
  search: 'M9 3a6 6 0 1 0 0 12A6 6 0 0 0 9 3zM13.5 13.5L17 17',
  more: 'M4 10h.01M10 10h.01M16 10h.01',
  left: 'M12 4l-6 6 6 6',
  right: 'M8 4l6 6-6 6',
  stop: 'M5 5h10v10H5z',
  retry: 'M4 10a6 6 0 1 1 2 4.5M4 16v-3h3',
  tidy: 'M3 4h5v4H3zM12 4h5v4h-5zM12 12h5v4h-5zM8 6h4M10 6v8h2',
  fit: 'M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4',
  minus: 'M4 10h12',
  out: 'M8 3H3v14h5M12 6l4 4-4 4M16 10H7',
  link: 'M8 12l4-4M9 5l2-2a3.5 3.5 0 0 1 5 5l-2 2M11 15l-2 2a3.5 3.5 0 0 1-5-5l2-2',
  menu: 'M3 5h14M3 10h14M3 15h14',
  // Steps
  start: 'M3 10h9M9 5l5 5-5 5M17 4v12',
  ai: 'M10 2v16M2 10h16M4.5 4.5l11 11M15.5 4.5l-11 11',
  condition: 'M2 10h6l5-6h5M8 10l5 6h5',
  http: 'M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM2.5 10h15M10 2.5c-5 5-5 10 0 15M10 2.5c5 5 5 10 0 15',
  n8n: 'M4 10h3M13 7l-6 3 6 3M2 10h.01M15 6h2v2h-2zM15 12h2v2h-2z',
  text: 'M3 5V3h14v2M10 3v14M7 17h6',
  wait: 'M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM10 6v4l3 2',
  notify: 'M4 14h12l-1.5-2V8.5a4.5 4.5 0 0 0-9 0V12zM8.5 17h3',
  result: 'M5 17V3h11l-3 4 3 4H5',
} satisfies Record<string, string> & Record<StepType, string>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="square" aria-hidden="true" className="shrink-0" {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}

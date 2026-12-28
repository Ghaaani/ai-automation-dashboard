import { useEffect, useState } from 'react';

/** Day shift or night shift in the signal box. Follows the device until the person chooses. */
export type Shift = 'day' | 'night';
const STORE = 'aad-shift';

export function useShift(): [Shift, () => void] {
  const [shift, setShift] = useState<Shift>(() => {
    try {
      const saved = localStorage.getItem(STORE);
      if (saved === 'day' || saved === 'night') return saved;
    } catch { /* storage is off */ }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day';
  });

  useEffect(() => {
    document.documentElement.dataset.shift = shift;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', shift === 'night' ? '#333d39' : '#c8d2c6');
  }, [shift]);

  return [shift, () => {
    const next = shift === 'day' ? 'night' : 'day';
    try { localStorage.setItem(STORE, next); } catch { /* storage is off */ }
    setShift(next);
  }];
}

import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { cx } from './format';
import { IconButton, messageOf } from '.';

interface Toast { id: number; text: string; bad: boolean }
interface Toaster { say: (text: string) => void; fail: (error: unknown) => void }

const Context = createContext<Toaster>({ say() {}, fail() {} });
export const useToast = () => use(Context);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const drop = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const add = useCallback((text: string, bad: boolean) => {
    const id = next.current++;
    setToasts((all) => [...all.filter((t) => t.text !== text).slice(-2), { id, text, bad }]);
    setTimeout(() => drop(id), bad ? 9000 : 4000);
  }, [drop]);
  const toaster = useMemo<Toaster>(() => ({ say: (text) => add(text, false), fail: (error) => add(messageOf(error), true) }), [add]);

  return (
    <Context value={toaster}>
      {children}
      <div className="pointer-events-none fixed inset-x-3 bottom-20 z-50 grid justify-items-center gap-2 md:bottom-6" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={cx('rise pointer-events-auto flex max-w-lg items-center gap-2 rounded-plate border-2 border-track py-1 pl-4 pr-1 font-medium', t.bad ? 'bg-bad-soft' : 'bg-sheet')}>
            <span className="py-1.5">{t.text}</span>
            <IconButton icon="close" small label="Close" onClick={() => drop(t.id)} />
          </div>
        ))}
      </div>
    </Context>
  );
}

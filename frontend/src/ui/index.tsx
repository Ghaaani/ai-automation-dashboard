import { useEffect, useId, useRef, type ComponentProps, type ReactNode } from 'react';
import { ApiError } from '@/api/client';
import type { RunStatus, StepStatus } from '@/api/types';
import { cx, STATUS } from './format';
import { Icon, type IconName } from './icons';

export { Icon } from './icons';

export function Lamp({ status }: { status: RunStatus | StepStatus }) {
  return <span className={`lamp lamp-${status}`} aria-hidden="true" />;
}

export function Status({ status, className }: { status: RunStatus | StepStatus; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2 whitespace-nowrap font-medium', (status === 'failed' || status === 'timed_out') && 'text-bad', className)}>
      <Lamp status={status} />
      {STATUS[status]}
    </span>
  );
}

export function IconButton({ icon, label, small, className, ...rest }: { icon: IconName; label: string; small?: boolean } & Omit<ComponentProps<'button'>, 'children'>) {
  return (
    <button type="button" className={cx('btn btn-icon', small && 'btn-small', className)} aria-label={label} title={label} {...rest}>
      <Icon name={icon} size={small ? 16 : 20} />
    </button>
  );
}

/** A label, its control, a hint and a problem, tied together for screen readers. */
export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string; className?: string; children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode }) {
  const id = useId();
  const help = hint || error ? `${id}-help` : undefined;
  return (
    <div className={className}>
      <label className="label" htmlFor={id}>{label}</label>
      {children({ id, 'aria-describedby': help, 'aria-invalid': error ? true : undefined })}
      {help && <p id={help} className={cx('mt-1 text-sm', error ? 'font-medium text-bad' : 'text-ink-2')}>{error ?? hint}</p>}
    </div>
  );
}

export function Check({ label, hint, ...rest }: { label: string; hint?: string } & ComponentProps<'input'>) {
  return (
    <label className="flex items-start gap-2.5">
      <input type="checkbox" className="mt-1 size-4.5 shrink-0 accent-ink" {...rest} />
      <span><span className="font-medium">{label}</span>{hint && <span className="hint block">{hint}</span>}</span>
    </label>
  );
}

export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && ref.current && !ref.current.open) {
      ref.current.showModal();
      // The browser starts at the close button. In a form, the first field is the better place.
      // On a touch screen that would open the keyboard over the dialog.
      if (window.matchMedia('(pointer: fine)').matches) ref.current.querySelector<HTMLElement>('input:not([type=radio], [type=checkbox]), textarea, select')?.focus();
    }
    if (!open && ref.current?.open) ref.current.close();
  }, [open]);

  return (
    <dialog ref={ref} className="box" style={wide ? { width: 'min(52rem, calc(100vw - 2rem))' } : undefined} onClose={onClose} aria-label={title}
      onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
      {open && (
        <div className="grid max-h-[inherit] grid-rows-[auto_1fr]">
          <header className="flex items-center justify-between gap-3 border-b border-line py-2 pl-5 pr-2">
            <h2>{title}</h2>
            <IconButton icon="close" label="Close" onClick={onClose} />
          </header>
          <div className="overflow-y-auto p-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid justify-items-center gap-2 px-6 py-12 text-center">
      <svg width="132" height="28" viewBox="0 0 132 28" aria-hidden="true"><path className="track-bed" d="M0 14h132" /><path className="track-lamps" d="M4 14h128" /></svg>
      <h3 className="mt-3">{title}</h3>
      {children && <p className="max-w-[46ch] text-ink-2">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : 'Something went wrong. Try again.');

export function Problem({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-plate bg-bad-soft px-4 py-3">
      <p className="font-medium">{messageOf(error)}</p>
      {retry && <button type="button" className="btn btn-small" onClick={retry}>Try again</button>}
    </div>
  );
}

export function Loading({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cx('grid gap-2', className)} role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-12" style={{ animationDelay: `${i * 90}ms` }} />)}
    </div>
  );
}

export function PageHead({ title, children, actions }: { title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1>{title}</h1>
        {children && <p className="mt-1.5 max-w-[62ch] text-ink-2">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Pager({ page, last, onPage }: { page: number; last: number; onPage: (page: number) => void }) {
  if (last <= 1) return null;
  return (
    <nav className="mt-4 flex items-center justify-center gap-3" aria-label="Pages">
      <IconButton icon="left" label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)} />
      <span>Page {page} of {last}</span>
      <IconButton icon="right" label="Next page" disabled={page >= last} onClick={() => onPage(page + 1)} />
    </nav>
  );
}

export function CopyBox({ text, label }: { text: string; label: string }) {
  const field = useRef<HTMLInputElement>(null);
  const done = useRef<HTMLSpanElement>(null);
  const copy = async () => {
    field.current?.select();
    try {
      await navigator.clipboard.writeText(text);
      if (done.current) done.current.textContent = 'Copied';
    } catch {
      // The text is selected now, so Ctrl+C still works.
      if (done.current) done.current.textContent = 'Selected. Press Ctrl+C';
    }
  };
  return (
    <div>
      <div className="flex gap-2">
        <input ref={field} className="field mono" readOnly value={text} aria-label={label} onFocus={(e) => e.target.select()} />
        <button type="button" className="btn" onClick={copy}><Icon name="copy" size={16} />Copy</button>
      </div>
      <span ref={done} className="hint" role="status" />
    </div>
  );
}

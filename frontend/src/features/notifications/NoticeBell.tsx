import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api } from '@/api/client';
import { useChange, useNotices } from '@/api/queries';
import { Lamp, Problem } from '@/ui';
import { ago, cx } from '@/ui/format';
import { Icon } from '@/ui/icons';

export function NoticeBell() {
  const notices = useNotices();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const read = useChange((id?: number) => api('POST', '/notifications/read', id ? { id } : {}), ['notices']);
  const unread = notices.data?.unread ?? 0;

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <div ref={box} className="md:relative">
      <button type="button" className="btn btn-icon relative" aria-expanded={open} aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} title="Notifications" onClick={() => setOpen(!open)}>
        <Icon name="bell" />
        {unread > 0 && <span className="absolute right-0 top-0 grid h-5 min-w-5 place-items-center rounded-full border-2 border-track bg-press px-1 text-xs font-bold leading-none text-press-ink">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <section aria-label="Notifications" className="rise absolute inset-x-2 top-full z-40 max-h-[70dvh] overflow-y-auto rounded-plate border-2 border-track bg-sheet md:inset-x-auto md:bottom-full md:left-0 md:top-auto md:mb-3 md:w-88">
          <header className="sticky top-0 flex items-center justify-between border-b border-line bg-sheet py-2 pl-4 pr-2">
            <h2 className="text-lg">Notifications</h2>
            {unread > 0 && <button type="button" className="btn btn-small btn-plain" onClick={() => read.mutate(undefined)}>Mark all as read</button>}
          </header>
          {notices.error && <Problem error={notices.error} />}
          {notices.data?.data.length === 0 && <p className="p-5 text-ink-2">Nothing yet. Finished and failed runs show up here.</p>}
          <ul>
            {notices.data?.data.map((n) => {
              const inside = (
                <>
                  <span className="mt-1.5"><Lamp status={n.type === 'run_failed' ? 'failed' : n.type === 'usage_alert' ? 'waiting' : n.read ? 'pending' : 'succeeded'} /></span>
                  <span className="min-w-0">
                    <span className={cx('block', !n.read && 'font-bold')}>{n.title}</span>
                    {n.body && <span className="line-clamp-2 block break-words text-sm text-ink-2">{n.body}</span>}
                    <span className="hint">{ago(n.created_at)}</span>
                  </span>
                </>
              );
              const style = 'flex w-full gap-3 px-4 py-2.5 text-left no-underline hover:bg-sheet-2';
              const press = () => { if (!n.read) read.mutate(n.id); setOpen(false); };
              return (
                <li key={n.id} className="border-b border-line last:border-0">
                  {n.run_id ? <Link to={`/runs/${n.run_id}`} className={style} onClick={press}>{inside}</Link>
                    : n.type === 'usage_alert' ? <Link to="/usage" className={style} onClick={press}>{inside}</Link>
                      : <button type="button" className={style} onClick={press}>{inside}</button>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

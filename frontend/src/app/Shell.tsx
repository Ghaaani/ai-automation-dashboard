import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useMatch } from 'react-router';
import { cx } from '@/ui/format';
import { Icon, type IconName } from '@/ui/icons';
import { IconButton } from '@/ui';
import { NoticeBell } from '@/features/notifications/NoticeBell';
import { useSession } from './session';
import { useShift } from './shift';

const PLACES: { to: string; name: string; icon: IconName }[] = [
  { to: '/', name: 'Overview', icon: 'board' },
  { to: '/workflows', name: 'Workflows', icon: 'flow' },
  { to: '/runs', name: 'Runs', icon: 'runs' },
  { to: '/prompts', name: 'Prompts', icon: 'prompt' },
  { to: '/chat', name: 'Chat', icon: 'chat' },
  { to: '/usage', name: 'Usage', icon: 'usage' },
  { to: '/settings', name: 'Settings', icon: 'settings' },
];

export function Shell() {
  const { user, signOut } = useSession();
  const [shift, turn] = useShift();
  const [menu, setMenu] = useState(false);
  const { pathname } = useLocation();
  // The canvas and the chat use the whole height. Every other page scrolls.
  const canvas = useMatch('/workflows/:id');
  const run = useMatch('/runs/:id');
  const chat = useMatch('/chat/*');
  const full = Boolean(canvas || run || chat);

  useEffect(() => {
    setMenu(false);
    if (!full) window.scrollTo(0, 0);
  }, [pathname, full]);

  return (
    <div className="md:grid md:min-h-dvh md:grid-cols-[13rem_1fr]">
      <a href="#main" className="btn btn-press fixed left-2 top-2 z-50 -translate-y-20 focus:translate-y-0" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to the page</a>

      <aside className="tiles hidden border-r-2 border-track md:sticky md:top-0 md:flex md:h-dvh md:flex-col">
        <Link to="/" className="block px-5 pb-4 pt-5 no-underline"><Wordmark /></Link>
        <nav aria-label="Main" className="relative flex-1 py-1">
          {/* The main line. Every page is a stop on it. */}
          <span aria-hidden="true" className="absolute bottom-0 left-[1.65rem] top-0 w-2.5 bg-track" />
          <ul>
            {PLACES.map((p) => (
              <li key={p.to}>
                <NavLink to={p.to} end={p.to === '/'} className={({ isActive }) => cx('group relative flex min-h-11 items-center gap-3 pl-5 pr-4 text-[1.0625rem] no-underline', isActive ? 'font-bold' : 'font-medium')}>
                  {({ isActive }) => (
                    <>
                      <span aria-hidden="true" className={cx('z-10 grid size-6 place-items-center rounded-full border-[3px] border-track transition-colors', isActive ? 'bg-press' : 'bg-sheet group-hover:bg-lamp')} />
                      {p.name}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center gap-1 border-t-2 border-track bg-panel p-2">
          <NoticeBell />
          <IconButton icon={shift === 'day' ? 'moon' : 'sun'} label={shift === 'day' ? 'Night shift (dark)' : 'Day shift (light)'} onClick={turn} />
          <IconButton icon="out" label="Sign out" onClick={signOut} className="ml-auto" />
        </div>
      </aside>

      <header className="tiles sticky top-0 z-30 flex h-14 items-center justify-between border-b-2 border-track pl-4 pr-1 md:hidden">
        <Link to="/" className="no-underline"><Wordmark small /></Link>
        <div className="flex items-center">
          <NoticeBell />
          <IconButton icon="menu" label="More" aria-expanded={menu} onClick={() => setMenu(!menu)} />
        </div>
        {menu && (
          <div className="rise absolute inset-x-0 top-full border-b-2 border-track bg-sheet p-3">
            <p className="hint px-2 pb-2">Signed in as {user?.name}</p>
            <div className="grid grid-cols-2 gap-2">
              {PLACES.slice(5).map((p) => <NavLink key={p.to} to={p.to} className="btn justify-start"><Icon name={p.icon} size={18} />{p.name}</NavLink>)}
              <button type="button" className="btn justify-start" onClick={turn}><Icon name={shift === 'day' ? 'moon' : 'sun'} size={18} />{shift === 'day' ? 'Night shift' : 'Day shift'}</button>
              <button type="button" className="btn justify-start" onClick={signOut}><Icon name="out" size={18} />Sign out</button>
            </div>
          </div>
        )}
      </header>

      <main id="main" tabIndex={-1} className={cx('min-w-0 outline-none', full ? 'h-[calc(100dvh-7.25rem)] md:h-dvh' : 'px-4 pb-28 pt-6 md:px-8 md:pb-16 md:pt-8')}>
        <Outlet />
      </main>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 h-15 border-t-2 border-track bg-panel pb-[env(safe-area-inset-bottom)] md:hidden">
        <span aria-hidden="true" className="absolute inset-x-0 top-[0.85rem] h-2 bg-track" />
        <ul className="grid h-full grid-cols-5">
          {PLACES.slice(0, 5).map((p) => (
            <li key={p.to}>
              <NavLink to={p.to} end={p.to === '/'} className="relative grid h-full justify-items-center pt-1.5 text-[0.8125rem] font-semibold leading-tight no-underline">
                {({ isActive }) => <><span aria-hidden="true" className={cx('size-5.5 rounded-full border-[3px] border-track', isActive ? 'bg-press' : 'bg-sheet')} />{p.name}</>}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

export function Wordmark({ small }: { small?: boolean }) {
  return (
    <span className={cx('block font-narrow font-bold leading-[0.95]', small ? 'text-lg' : 'text-[1.5rem]')}>
      {small ? 'AI Automation Dashboard' : <>AI Automation<br />Dashboard</>}
    </span>
  );
}

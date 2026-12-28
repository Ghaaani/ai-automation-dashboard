import { NavLink } from 'react-router';
import { cx } from '@/ui/format';

export function WorkflowTabs({ id }: { id: number }) {
  return (
    <nav aria-label="Workflow" className="flex">
      {[['', 'Build'], ['/history', 'History'], ['/webhook', 'Webhook']].map(([path, name]) => (
        <NavLink key={name} end to={`/workflows/${id}${path}`} className={({ isActive }) => cx('border-b-4 px-3 py-1.5 font-semibold no-underline', isActive ? 'border-press' : 'border-transparent text-ink-2 hover:text-ink')}>{name}</NavLink>
      ))}
    </nav>
  );
}

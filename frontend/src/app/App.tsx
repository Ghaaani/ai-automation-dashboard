import { QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, createHashRouter, isRouteErrorResponse, Link, Navigate, Outlet, RouterProvider, useRouteError, type RouteObject } from 'react-router';
import { queryClient } from '@/api/queries';
import { LoginPage } from '@/features/auth/LoginPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { Empty, Loading } from '@/ui';
import { ToastProvider } from '@/ui/toast';
import { SessionProvider, useSession, type SignIn } from './session';
import { Shell } from './Shell';

const page = (load: () => Promise<Record<string, unknown>>, name: string) => {
  const Page = lazy(async () => ({ default: (await load())[name] as () => ReactNode }));
  return <Suspense fallback={<div className="p-6"><Loading /></div>}><Page /></Suspense>;
};

export const routes: RouteObject[] = [{
  element: <Gate />,
  errorElement: <Broken />,
  children: [{
    element: <Shell />,
    children: [{
      errorElement: <Broken />,
      children: [
        { path: '/', element: <DashboardPage /> },
        { path: '/workflows', element: page(() => import('@/features/workflows/WorkflowsPage'), 'WorkflowsPage') },
        { path: '/workflows/:id', element: page(() => import('@/features/workflows/BuilderPage'), 'BuilderPage') },
        { path: '/workflows/:id/history', element: page(() => import('@/features/workflows/HistoryPage'), 'HistoryPage') },
        { path: '/workflows/:id/webhook', element: page(() => import('@/features/workflows/WebhookPage'), 'WebhookPage') },
        { path: '/runs', element: page(() => import('@/features/runs/RunsPage'), 'RunsPage') },
        { path: '/runs/:id', element: page(() => import('@/features/runs/RunPage'), 'RunPage') },
        { path: '/prompts', element: page(() => import('@/features/prompts/PromptsPage'), 'PromptsPage') },
        { path: '/prompts/:id', element: page(() => import('@/features/prompts/PromptPage'), 'PromptPage') },
        { path: '/chat', element: page(() => import('@/features/chat/ChatPage'), 'ChatPage') },
        { path: '/chat/:id', element: page(() => import('@/features/chat/ChatPage'), 'ChatPage') },
        { path: '/usage', element: page(() => import('@/features/usage/UsagePage'), 'UsagePage') },
        { path: '/settings', element: page(() => import('@/features/settings/SettingsPage'), 'SettingsPage') },
        { path: '*', element: <Empty title="This page does not exist" action={<Link className="btn" to="/">Go to the overview</Link>} /> },
      ],
    }],
  }],
}, { path: '/login', element: <Visitors /> }];

/** Everything behind this needs a signed-in person. */
function Gate() {
  const { user, checking } = useSession();
  if (checking) return <div className="tiles grid min-h-dvh place-items-center"><Loading rows={1} className="w-40" /></div>;
  return user ? <Outlet /> : <Navigate to="/login" replace />;
}

function Visitors() {
  const { user } = useSession();
  return user ? <Navigate to="/" replace /> : <LoginPage />;
}

/** One broken page should not take the whole app with it. */
function Broken() {
  const error = useRouteError();
  if (!isRouteErrorResponse(error)) console.error(error);
  return (
    <Empty title="This page stopped working" action={<button type="button" className="btn btn-press" onClick={() => window.location.reload()}>Load it again</button>}>
      Your saved work is safe. If it happens again, the browser console shows what went wrong.
    </Empty>
  );
}

export function App({ initial }: { initial?: SignIn }) {
  const router = import.meta.env.VITE_DEMO ? createHashRouter(routes) : createBrowserRouter(routes);
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider initial={initial}>
        <ToastProvider><RouterProvider router={router} /></ToastProvider>
      </SessionProvider>
    </QueryClientProvider>
  );
}

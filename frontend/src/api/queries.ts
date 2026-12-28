import { keepPreviousData, QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from './client';
import type { AiKeyStatus, ChatMessage, ChatSession, Connection, Dashboard, Facets, Graph, Hook, Issue, Meta, Notice, Page, Prompt, Run, Timing, Usage, Workflow } from './types';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      refetchOnWindowFocus: true,
      // A wrong request stays wrong. Only try again when the server or the network had a problem.
      retry: (count, error) => count < 2 && (!(error instanceof ApiError) || error.status === 0 || error.status >= 500),
    },
  },
});

export const isOver = (status: string) => !['queued', 'running'].includes(status);

const query = (values: Record<string, string | number | boolean | null | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value !== undefined && value !== null && value !== '' && value !== false) params.set(key, value === true ? '1' : String(value));
  const text = params.toString();
  return text ? `?${text}` : '';
};

type Data<T> = { data: T };
const data = <T,>(path: string, signal?: AbortSignal) => api<Data<T>>('GET', path, undefined, { signal }).then((r) => r.data);

export const useMeta = () => useQuery({ queryKey: ['meta'], queryFn: ({ signal }) => data<Meta>('/meta', signal), staleTime: Infinity });
export const useDashboard = () => useQuery({ queryKey: ['dashboard'], queryFn: ({ signal }) => data<Dashboard>('/dashboard', signal), refetchInterval: (q) => (q.state.data?.active.length ? 1500 : 30_000) });
export const useUsage = (days: number) => useQuery({ queryKey: ['usage', days], queryFn: ({ signal }) => data<Usage>(`/usage?days=${days}`, signal), placeholderData: keepPreviousData });

export interface PromptFilter { q?: string; category?: number | null; tag?: string | null; favorite?: boolean; published?: boolean; page?: number }
export const usePrompts = (filter: PromptFilter) => useQuery({ queryKey: ['prompts', filter], queryFn: ({ signal }) => api<Page<Prompt>>('GET', `/prompts${query({ ...filter })}`, undefined, { signal }), placeholderData: keepPreviousData });
export const usePrompt = (id: number | null) => useQuery({ queryKey: ['prompt', id], enabled: id !== null, queryFn: ({ signal }) => data<Prompt>(`/prompts/${id}`, signal) });
export const useFacets = () => useQuery({ queryKey: ['prompts', 'facets'], queryFn: ({ signal }) => data<Facets>('/prompts/facets', signal) });

export const useWorkflows = (filter: { q?: string; page?: number } = {}) => useQuery({ queryKey: ['workflows', filter], queryFn: ({ signal }) => api<Page<Workflow>>('GET', `/workflows${query({ ...filter })}`, undefined, { signal }), placeholderData: keepPreviousData });
export type FullWorkflow = { data: Workflow; issues: Issue[] };
export const useWorkflow = (id: number) => useQuery({ queryKey: ['workflow', id], queryFn: ({ signal }) => api<FullWorkflow>('GET', `/workflows/${id}`, undefined, { signal }) });
export const useTimings = (id: number) => useQuery({ queryKey: ['workflow', id, 'timings'], queryFn: ({ signal }) => data<Timing[]>(`/workflows/${id}/timings`, signal) });
export const useHook = (id: number) => useQuery({ queryKey: ['workflow', id, 'hook'], queryFn: ({ signal }) => data<Hook | null>(`/workflows/${id}/hook`, signal) });

export interface RunFilter { status?: string; trigger?: string; workflow?: number | null; q?: string; from?: string; to?: string; page?: number }
export const useRuns = (filter: RunFilter) => useQuery({
  queryKey: ['runs', filter],
  queryFn: ({ signal }) => api<Page<Run>>('GET', `/runs${query({ ...filter })}`, undefined, { signal }),
  placeholderData: keepPreviousData,
  refetchInterval: (q) => (q.state.data?.data.some((r) => !isOver(r.status)) ? 2000 : false),
});
/** Asks again about once a second while the run is going, and stops when it is over. */
export const useRun = (id: string) => useQuery({
  queryKey: ['run', id],
  queryFn: ({ signal }) => data<Run>(`/runs/${id}`, signal),
  refetchInterval: (q) => (q.state.data && isOver(q.state.data.status) ? false : import.meta.env.VITE_DEMO ? 250 : 900),
});

export const useChats = () => useQuery({ queryKey: ['chats'], queryFn: ({ signal }) => api<Page<ChatSession>>('GET', '/chats', undefined, { signal }) });
export type FullChat = ChatSession & { messages: ChatMessage[] };
export const useChat = (id: number | null) => useQuery({ queryKey: ['chat', id], enabled: id !== null, queryFn: ({ signal }) => data<FullChat>(`/chats/${id}`, signal) });

export const useAiKey = () => useQuery({ queryKey: ['ai-key'], queryFn: ({ signal }) => data<AiKeyStatus>('/ai-key', signal) });
export const useConnections = () => useQuery({ queryKey: ['connections'], queryFn: ({ signal }) => data<Connection[]>('/connections', signal) });
export const useNotices = () => useQuery({ queryKey: ['notices'], queryFn: ({ signal }) => api<{ data: Notice[]; unread: number }>('GET', '/notifications', undefined, { signal }), refetchInterval: 20_000 });

/** A change on the server, followed by a refresh of the lists it touches. */
export function useChange<Input, Output>(run: (input: Input) => Promise<Output>, touches: string[]) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSettled: () => Promise.all(touches.map((key) => client.invalidateQueries({ queryKey: [key] }))),
  });
}

export const saveWorkflow = (id: number, change: { name?: string; description?: string; graph?: Graph; revision: number }) => api<FullWorkflow>('PATCH', `/workflows/${id}`, change);
export const startRun = (id: number, input: Record<string, unknown>, key: string) => api<Data<Run>>('POST', `/workflows/${id}/runs`, { input }, { key }).then((r) => r.data);
export const retryRun = (id: string, from: 'failed' | 'start', key: string) => api<Data<Run>>('POST', `/runs/${id}/retry`, { from }, { key }).then((r) => r.data);
export const cancelRun = (id: string) => api<Data<Run>>('POST', `/runs/${id}/cancel`).then((r) => r.data);

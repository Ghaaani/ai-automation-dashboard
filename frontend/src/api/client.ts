export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code = 'error',
    readonly errors: Record<string, string[]> = {},
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }

  /** The first problem of one form field. */
  field(name: string): string | undefined {
    return this.errors[name]?.[0];
  }
}

export interface Reply {
  status: number;
  body: unknown;
}

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface Send {
  method: Method;
  path: string;
  body?: unknown;
  key?: string;
  signal?: AbortSignal;
}

/** Everything the app needs from a server. The demo build puts a stand-in here. */
export interface Transport {
  send(request: Send, token: string | null): Promise<Reply>;
  stream(path: string, body: unknown, token: string | null, onEvent: (event: string, data: unknown) => void, signal: AbortSignal): Promise<void>;
}

const base = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`;

function headers(token: string | null, key?: string): HeadersInit {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(key ? { 'Idempotency-Key': key } : {}),
  };
}

async function reach(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(base + path, init);
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError(0, 'The server cannot be reached. Check your connection and try again.', 'offline');
  }
}

const server: Transport = {
  async send({ method, path, body, key, signal }, token) {
    const response = await reach(path, { method, headers: headers(token, key), body: body === undefined ? undefined : JSON.stringify(body), signal });
    const text = await response.text();
    let json: unknown = null;
    try {
      json = text === '' ? null : JSON.parse(text);
    } catch {
      // A proxy or a crashed server can answer with a page. Its text helps nobody here.
    }
    return { status: response.status, body: json };
  },

  async stream(path, body, token, onEvent, signal) {
    const response = await reach(path, { method: 'POST', headers: headers(token), body: JSON.stringify(body), signal });
    if (!response.ok || !response.body) throw toError({ status: response.status, body: await response.json().catch(() => null) });

    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      const parts = (rest + value).split('\n\n');
      rest = parts.pop() ?? '';
      for (const part of parts) {
        const event = /^event: (.+)$/m.exec(part)?.[1];
        const data = /^data: (.+)$/m.exec(part)?.[1];
        if (event && data) onEvent(event, JSON.parse(data));
      }
    }
  },
};

let transport: Transport = server;
export const setTransport = (next: Transport) => { transport = next; };

let token: string | null = null;
let onSignedOut = () => {};
export const setToken = (next: string | null) => { token = next; };
export const whenSignedOut = (action: () => void) => { onSignedOut = action; };

function toError({ status, body }: Reply): ApiError {
  const b = (body ?? {}) as { message?: string; code?: string; errors?: Record<string, string[]> };
  if (status === 401 && token) onSignedOut();
  const fallback = status >= 500 ? 'Something went wrong on the server. Try again in a moment.' : 'That did not work.';
  return new ApiError(status, (status < 500 && b.message) || fallback, b.code, b.errors, b as Record<string, unknown>);
}

export async function api<T>(method: Method, path: string, body?: unknown, options: { key?: string; signal?: AbortSignal } = {}): Promise<T> {
  const reply = await transport.send({ method, path, body, ...options }, token);
  if (reply.status >= 400) throw toError(reply);
  return reply.body as T;
}

export const stream: (path: string, body: unknown, onEvent: (event: string, data: unknown) => void, signal: AbortSignal) => Promise<void> = (path, body, onEvent, signal) =>
  transport.stream(path, body, token, onEvent, signal);

/** One key per press of a button. A repeated request with the same key does nothing new. */
export const newKey = () => `web-${crypto.randomUUID()}`;

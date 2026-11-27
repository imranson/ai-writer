import type { CitationMeta, PipelineEvent } from '../../shared/types';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body instanceof FormData || body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const msg = data.error ? `${data.error}${data.issues ? ` — ${data.issues.join('; ')}` : ''}` : `Request failed (${res.status})`;
    throw new ApiError(msg, res.status);
  }
  return res.json() as Promise<T>;
}

/** POST to a pipeline endpoint and dispatch its server-sent events. Resolves when the stream ends. */
export async function streamPipeline(path: string, body: unknown, onEvent: (e: PipelineEvent) => void, signal?: AbortSignal): Promise<void> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.error ? `${data.error}${data.issues ? ` — ${data.issues.join('; ')}` : ''}` : `Request failed (${res.status})`, res.status);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let error: string | null = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buf.indexOf('\n\n')) >= 0) {
      const raw = buf.slice(0, sep);
      buf = buf.slice(sep + 2);
      const data = raw
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).replace(/^ /, ''))
        .join('\n');
      if (!data) continue;
      const evt = JSON.parse(data) as PipelineEvent;
      if (evt.type === 'error') error = evt.message;
      else onEvent(evt);
    }
  }
  if (error) throw new ApiError(error, 500);
}

export interface SessionInfo {
  authRequired: boolean;
  authenticated: boolean;
  configured: boolean;
}

export interface AppConfig {
  models: string[];
  modelError?: string;
  defaults: { writer: string; verifier: string; analyzer: string };
  webSearch: boolean;
}

export interface WebResult {
  title: string;
  url: string;
  content: string;
}

export interface ScholarlyResult {
  meta: CitationMeta;
  abstract: string;
  oaUrl?: string;
  citedBy: number;
}

export interface ReferenceCheck {
  reference: string;
  status: 'verified' | 'possible' | 'not_found';
  score: number;
  match?: CitationMeta;
  note: string;
}

export const api = {
  session: () => request<SessionInfo>('/api/session'),
  login: (password: string) => request<{ ok: true }>('/api/login', { password }),
  logout: () => request<{ ok: true }>('/api/logout', {}),
  config: () => request<AppConfig>('/api/config'),
  parseFiles: (files: File[]) => {
    const fd = new FormData();
    for (const f of files) fd.append('files', f);
    return request<{ results: { name: string; content?: string; doi?: string; error?: string }[] }>('/api/sources/parse', fd);
  },
  fetchUrl: (url: string) => request<{ title: string; content: string; url: string }>('/api/sources/fetch', { url }),
  webSearch: (query: string) => request<{ results: WebResult[] }>('/api/search/web', { query }),
  scholarly: (query: string) => request<{ results: ScholarlyResult[] }>('/api/search/scholarly', { query }),
  doi: (doi: string) => request<{ meta: CitationMeta; abstract: string }>('/api/citations/doi', { doi }),
  checkRefs: (text: string) => request<{ results: ReferenceCheck[] }>('/api/citations/check', { text }),
  exportDocx: async (markdown: string, bibliography: string[], title: string) => {
    const res = await fetch('/api/export/docx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ markdown, bibliography, title }),
      credentials: 'same-origin',
    });
    if (!res.ok) throw new ApiError('Export failed', res.status);
    return res.blob();
  },
};

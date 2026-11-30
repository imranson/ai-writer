import type { AppInfo, ModelInfo, StreamEvent, WriteRequest } from '../../shared/types';

export class ApiError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}

async function json<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  return data;
}

const post = (path: string, body: unknown, signal?: AbortSignal) =>
  fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });

export const api = {
  info: () => fetch('/api/info').then((r) => json<AppInfo>(r)),
  login: (password: string) => post('/api/login', { password }).then((r) => json<{ ok: true }>(r)),
  logout: () => post('/api/logout', {}).then((r) => json<{ ok: true }>(r)),
  models: () => fetch('/api/models').then((r) => json<{ models: ModelInfo[]; defaultModel: string; warning?: string }>(r)),

  async extract(file: File): Promise<{ name: string; text: string }> {
    const form = new FormData();
    form.append('file', file);
    return json(await fetch('/api/extract', { method: 'POST', body: form }));
  },

  async docx(markdown: string, title: string): Promise<Blob> {
    const res = await post('/api/export/docx', { markdown, title });
    if (!res.ok) await json(res);
    return res.blob();
  },
};

export type DoneEvent = Extract<StreamEvent, { t: 'done' }>;

/** POSTs a write request and dispatches NDJSON events as they arrive. */
export async function streamWrite(req: WriteRequest, onEvent: (e: StreamEvent) => void, signal: AbortSignal): Promise<DoneEvent> {
  const res = await post('/api/write', req, signal);
  if (!res.ok || !res.body) await json(res);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let done: DoneEvent | undefined;
  const handle = (line: string) => {
    if (!line.trim()) return;
    const e = JSON.parse(line) as StreamEvent;
    if (e.t === 'error') throw new ApiError(e.message);
    if (e.t === 'done') done = e;
    onEvent(e);
  };
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      handle(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
    }
  }
  handle(buf);
  if (!done) throw new ApiError('The connection closed before the model finished. Use "Continue" to resume.');
  return done;
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Minimal Ollama client (native /api/chat) for Ollama Cloud (https://ollama.com)
 * or a local Ollama server. Also wraps the hosted web_search / web_fetch APIs.
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOptions {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  seed?: number;
  maxTokens?: number;
  json?: boolean;
  signal?: AbortSignal;
}

/** Abstraction over the model provider so the pipeline can be tested with scripted fakes. */
export interface LLM {
  chat(opts: ChatOptions): Promise<string>;
  stream(opts: ChatOptions): AsyncIterable<string>;
}

export class LLMError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

export interface OllamaConfig {
  baseUrl: string;
  webUrl: string;
  apiKey: string;
  think?: boolean | string;
  numCtx?: number;
  formatJson?: boolean;
}

const RETRYABLE = new Set([408, 409, 425, 429, 500, 502, 503, 504, 529]);

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(signal.reason ?? new Error('aborted'));
      },
      { once: true },
    );
  });
}

/** Strips <think>…</think> blocks that some models emit inline in content. */
export function stripThinking(s: string): string {
  let out = s.replace(/<think>[\s\S]*?<\/think>/g, '');
  const close = out.indexOf('</think>'); // reasoning emitted without an opening tag
  if (close >= 0) out = out.slice(close + 8);
  return out.trim();
}

class ThinkFilter {
  private buf = '';
  private state: 'start' | 'thinking' | 'content' = 'start';
  push(chunk: string): string {
    if (this.state === 'content') return chunk;
    this.buf += chunk;
    if (this.state === 'start') {
      const t = this.buf.trimStart();
      if (t.length < 7 && '<think>'.startsWith(t)) return '';
      if (t.startsWith('<think>')) this.state = 'thinking';
      else {
        this.state = 'content';
        const out = this.buf;
        this.buf = '';
        return out;
      }
    }
    const end = this.buf.indexOf('</think>');
    if (end < 0) return '';
    this.state = 'content';
    const out = this.buf.slice(end + 8).replace(/^\s+/, '');
    this.buf = '';
    return out;
  }
}

export class OllamaClient implements LLM {
  constructor(private cfg: OllamaConfig) {}

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.cfg.apiKey) h.Authorization = `Bearer ${this.cfg.apiKey}`;
    return h;
  }

  private body(o: ChatOptions, stream: boolean) {
    const options: Record<string, unknown> = {};
    if (o.temperature !== undefined) options.temperature = o.temperature;
    if (o.seed !== undefined) options.seed = o.seed;
    if (o.maxTokens !== undefined) options.num_predict = o.maxTokens;
    if (this.cfg.numCtx) options.num_ctx = this.cfg.numCtx;
    const body: Record<string, unknown> = { model: o.model, messages: o.messages, stream, options };
    if (this.cfg.think !== undefined) body.think = this.cfg.think;
    if (o.json && this.cfg.formatJson) body.format = 'json';
    return JSON.stringify(body);
  }

  private async post(path: string, body: string, signal?: AbortSignal, base = this.cfg.baseUrl): Promise<Response> {
    let attempt = 0;
    for (;;) {
      attempt++;
      try {
        const res = await fetch(`${base}${path}`, { method: 'POST', headers: this.headers(), body, signal });
        if (res.ok) return res;
        const text = await res.text().catch(() => '');
        if (RETRYABLE.has(res.status) && attempt < 4) {
          const ra = Number(res.headers.get('retry-after'));
          await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 30_000) : 1000 * 2 ** attempt, signal);
          continue;
        }
        let msg = text;
        try {
          msg = JSON.parse(text).error ?? text;
        } catch {
          /* keep raw */
        }
        if (res.status === 401 || res.status === 403) msg = `Ollama rejected the API key (${res.status}). Check OLLAMA_API_KEY. ${msg}`;
        if (res.status === 404 && /model/i.test(msg)) msg = `Model not found on Ollama: ${msg}. Pick a model from Settings.`;
        throw new LLMError(`Ollama ${res.status}: ${msg.slice(0, 500)}`, res.status);
      } catch (err) {
        if (signal?.aborted) throw err;
        if (err instanceof LLMError) throw err;
        if (attempt < 4) {
          await sleep(1000 * 2 ** attempt, signal);
          continue;
        }
        throw new LLMError(`Network error contacting Ollama: ${(err as Error).message}`);
      }
    }
  }

  async chat(o: ChatOptions): Promise<string> {
    const signal = o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(15 * 60_000)]) : AbortSignal.timeout(15 * 60_000);
    const res = await this.post('/api/chat', this.body(o, false), signal);
    const data = (await res.json()) as { message?: { content?: string }; error?: string };
    if (data.error) throw new LLMError(data.error);
    return stripThinking(data.message?.content ?? '');
  }

  async *stream(o: ChatOptions): AsyncIterable<string> {
    const res = await this.post('/api/chat', this.body(o, true), o.signal);
    if (!res.body) throw new LLMError('Empty streaming response');
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const filter = new ThinkFilter();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const evt = JSON.parse(line) as { message?: { content?: string }; error?: string; done?: boolean };
        if (evt.error) throw new LLMError(evt.error);
        const piece = evt.message?.content;
        if (piece) {
          const out = filter.push(piece);
          if (out) yield out;
        }
      }
    }
    const tail = buf.trim();
    if (tail) {
      const evt = JSON.parse(tail) as { message?: { content?: string }; error?: string };
      if (evt.error) throw new LLMError(evt.error);
      if (evt.message?.content) {
        const out = filter.push(evt.message.content);
        if (out) yield out;
      }
    }
  }

  async listModels(): Promise<string[]> {
    const res = await fetch(`${this.cfg.baseUrl}/api/tags`, { headers: this.headers(), signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new LLMError(`Could not list models (${res.status})`, res.status);
    const data = (await res.json()) as { models?: { name?: string; model?: string }[] };
    return (data.models ?? []).map((m) => m.model ?? m.name ?? '').filter(Boolean).sort();
  }

  async webSearch(query: string, maxResults = 8, signal?: AbortSignal): Promise<{ title: string; url: string; content: string }[]> {
    if (!this.cfg.apiKey) throw new LLMError('Web search requires OLLAMA_API_KEY');
    const res = await this.post('/api/web_search', JSON.stringify({ query, max_results: Math.min(10, maxResults) }), signal, this.cfg.webUrl);
    const data = (await res.json()) as { results?: { title?: string; url?: string; content?: string }[] };
    return (data.results ?? []).map((r) => ({ title: r.title ?? r.url ?? '', url: r.url ?? '', content: r.content ?? '' }));
  }

  async webFetch(url: string, signal?: AbortSignal): Promise<{ title: string; content: string; links: string[] }> {
    if (!this.cfg.apiKey) throw new LLMError('Web fetch requires OLLAMA_API_KEY');
    const res = await this.post('/api/web_fetch', JSON.stringify({ url }), signal, this.cfg.webUrl);
    const data = (await res.json()) as { title?: string; content?: string; links?: string[] };
    return { title: data.title ?? url, content: data.content ?? '', links: data.links ?? [] };
  }
}

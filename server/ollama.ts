/**
 * Minimal client for the native Ollama chat API, used against Ollama Cloud
 * (https://ollama.com, Bearer API key) or a local Ollama server.
 * Reasoning ("thinking") is streamed separately from document text.
 */
import type { ModelInfo } from '../shared/types.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamOptions {
  model: string;
  messages: ChatMessage[];
  /** undefined = model default; 'low' = light reasoning. */
  think?: boolean | 'low';
  temperature?: number;
  signal?: AbortSignal;
}

export type LLMChunk =
  | { type: 'thinking'; text: string }
  | { type: 'content'; text: string }
  | { type: 'done'; promptTokens?: number; outputTokens?: number; seconds?: number; truncated?: boolean };

/** Provider abstraction so the server can be tested with a scripted fake. */
export interface LLM {
  stream(opts: StreamOptions): AsyncIterable<LLMChunk>;
  listModels(): Promise<ModelInfo[]>;
}

export class LLMError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504, 529]);
const MAX_ATTEMPTS = 3;

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/**
 * Some models emit reasoning inline as <think>…</think> at the start of the
 * content. This routes it to "thinking" chunks, handling tags split across
 * stream chunks.
 */
export class ThinkSplitter {
  private buf = '';
  private inThink = false;
  private started = false;

  push(text: string): LLMChunk[] {
    this.buf += text;
    const out: LLMChunk[] = [];
    for (;;) {
      if (this.inThink) {
        const end = this.buf.indexOf('</think>');
        if (end >= 0) {
          if (end > 0) out.push({ type: 'thinking', text: this.buf.slice(0, end) });
          this.buf = this.buf.slice(end + 8);
          this.inThink = false;
          this.started = false; // trim whitespace before the real content
          continue;
        }
        const keep = 8; // a partial "</think>" may straddle chunks
        if (this.buf.length > keep) {
          out.push({ type: 'thinking', text: this.buf.slice(0, -keep) });
          this.buf = this.buf.slice(-keep);
        }
        return out;
      }
      if (!this.started) {
        const t = this.buf.trimStart();
        if (!t || (t.length < 7 && '<think>'.startsWith(t))) {
          this.buf = t;
          return out;
        }
        this.started = true;
        if (t.startsWith('<think>')) {
          this.inThink = true;
          this.buf = t.slice(7);
          continue;
        }
        this.buf = t;
      }
      if (this.buf) out.push({ type: 'content', text: this.buf });
      this.buf = '';
      return out;
    }
  }

  flush(): LLMChunk[] {
    const rest = this.buf;
    this.buf = '';
    if (!rest) return [];
    return [{ type: this.inThink ? 'thinking' : 'content', text: rest }];
  }
}

interface OllamaChunk {
  message?: { content?: string; thinking?: string };
  error?: string;
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  total_duration?: number;
}

export class OllamaClient implements LLM {
  constructor(private cfg: { baseUrl: string; apiKey: string; numCtx?: number }) {}

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.cfg.apiKey) h.Authorization = `Bearer ${this.cfg.apiKey}`;
    return h;
  }

  private body(o: StreamOptions, includeThink: boolean): string {
    const options: Record<string, unknown> = {};
    if (o.temperature !== undefined) options.temperature = o.temperature;
    if (this.cfg.numCtx) options.num_ctx = this.cfg.numCtx;
    const body: Record<string, unknown> = { model: o.model, messages: o.messages, stream: true, options };
    if (includeThink && o.think !== undefined) body.think = o.think;
    return JSON.stringify(body);
  }

  private async open(o: StreamOptions): Promise<Response> {
    let includeThink = true;
    for (let attempt = 1; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(`${this.cfg.baseUrl}/api/chat`, {
          method: 'POST',
          headers: this.headers(),
          body: this.body(o, includeThink),
          signal: o.signal,
        });
      } catch (err) {
        if (o.signal?.aborted) throw err;
        if (attempt < MAX_ATTEMPTS) {
          await sleep(800 * 2 ** attempt, o.signal);
          continue;
        }
        throw new LLMError(`Could not reach Ollama: ${(err as Error).message}`);
      }
      if (res.ok) return res;

      const raw = await res.text().catch(() => '');
      let msg = raw;
      try {
        msg = (JSON.parse(raw) as { error?: string }).error ?? raw;
      } catch {
        /* keep raw text */
      }
      // Some models reject an explicit think flag: retry once without it.
      if (res.status === 400 && includeThink && o.think !== undefined && /think/i.test(msg)) {
        includeThink = false;
        continue;
      }
      if (RETRYABLE.has(res.status) && attempt < MAX_ATTEMPTS) {
        const ra = Number(res.headers.get('retry-after'));
        await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 20_000) : 1000 * 2 ** attempt, o.signal);
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        throw new LLMError('Ollama rejected the API key. Check OLLAMA_API_KEY on the server.', res.status);
      }
      if (res.status === 404) {
        throw new LLMError(`Model "${o.model}" was not found on Ollama. Choose another model in Settings.`, 404);
      }
      if (res.status === 429) {
        throw new LLMError('Ollama usage limit reached. Wait a moment or choose another model.', 429);
      }
      throw new LLMError(`Ollama error ${res.status}: ${String(msg).slice(0, 400)}`, res.status);
    }
  }

  async *stream(o: StreamOptions): AsyncIterable<LLMChunk> {
    const res = await this.open(o);
    if (!res.body) throw new LLMError('Ollama returned an empty response');
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const splitter = new ThinkSplitter();
    let buf = '';
    let final: OllamaChunk | undefined;

    const handle = function* (line: string): Generator<LLMChunk> {
      if (!line.trim()) return;
      let evt: OllamaChunk;
      try {
        evt = JSON.parse(line) as OllamaChunk;
      } catch {
        return; // ignore malformed keep-alive fragments
      }
      if (evt.error) throw new LLMError(evt.error);
      if (evt.message?.thinking) yield { type: 'thinking', text: evt.message.thinking };
      if (evt.message?.content) yield* splitter.push(evt.message.content);
      if (evt.done) final = evt;
    };

    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl);
          buf = buf.slice(nl + 1);
          yield* handle(line);
        }
      }
      yield* handle(buf + decoder.decode());
      yield* splitter.flush();
    } finally {
      reader.releaseLock();
    }

    yield {
      type: 'done',
      promptTokens: final?.prompt_eval_count,
      outputTokens: final?.eval_count,
      seconds: final?.total_duration ? Math.round(final.total_duration / 1e8) / 10 : undefined,
      truncated: final?.done_reason === 'length',
    };
  }

  async listModels(): Promise<ModelInfo[]> {
    const res = await fetch(`${this.cfg.baseUrl}/api/tags`, { headers: this.headers(), signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new LLMError(`Could not list models (${res.status})`, res.status);
    const data = (await res.json()) as { models?: { name?: string; model?: string; capabilities?: string[] }[] };
    return (data.models ?? [])
      .map((m) => ({ name: m.model ?? m.name ?? '', capabilities: m.capabilities ?? [] }))
      .filter((m) => m.name && (m.capabilities.length === 0 || m.capabilities.includes('completion')))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}

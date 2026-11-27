import { jsonrepair } from 'jsonrepair';
import type { z } from 'zod';
import type { ChatMessage, LLM } from './ollama.js';

/** Return every balanced top-level {...} substring, in order (all our schemas are objects). */
export function balancedJsonCandidates(text: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{') continue;
    let depth = 0;
    let closed = false;
    let inStr = false;
    let esc = false;
    for (let j = i; j < text.length; j++) {
      const c = text[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) {
          out.push(text.slice(i, j + 1));
          i = j;
          closed = true;
          break;
        }
      }
    }
    if (!closed) {
      out.push(text.slice(i)); // truncated object: let jsonrepair try to close it
      break;
    }
  }
  return out;
}

export function parseLooseJson(text: string): unknown[] {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  const candidates = [cleaned, ...balancedJsonCandidates(cleaned)];
  const parsed: unknown[] = [];
  for (const c of candidates) {
    try {
      parsed.push(JSON.parse(c));
      continue;
    } catch {
      /* try repair */
    }
    try {
      parsed.push(JSON.parse(jsonrepair(c)));
    } catch {
      /* ignore */
    }
  }
  return parsed;
}

export interface ChatJsonOptions<S extends z.ZodType> {
  model: string;
  system: string;
  user: string;
  schema: S;
  temperature?: number;
  maxRetries?: number;
  signal?: AbortSignal;
}

const JSON_RULES =
  '\n\nOUTPUT FORMAT: Respond with exactly one JSON object and nothing else — no prose, no Markdown code fences. Use double quotes. Escape quotes inside strings.';

/**
 * Ask for JSON, validate with Zod, and feed validation errors back to the model
 * for self-correction. (Ollama Cloud does not support schema-constrained output.)
 */
export async function chatJSON<S extends z.ZodType>(llm: LLM, o: ChatJsonOptions<S>): Promise<z.infer<S>> {
  const messages: ChatMessage[] = [
    { role: 'system', content: o.system + JSON_RULES },
    { role: 'user', content: o.user },
  ];
  const retries = o.maxRetries ?? 2;
  let lastError = '';
  for (let attempt = 0; attempt <= retries; attempt++) {
    const raw = await llm.chat({ model: o.model, messages, temperature: o.temperature ?? 0, seed: 7, json: true, signal: o.signal });
    const candidates = parseLooseJson(raw);
    for (const c of candidates) {
      const r = o.schema.safeParse(c);
      if (r.success) return r.data;
      lastError = r.error.issues
        .slice(0, 8)
        .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('; ');
    }
    if (candidates.length === 0) lastError = 'No parseable JSON object found in your reply.';
    messages.push({ role: 'assistant', content: raw.slice(0, 20_000) });
    messages.push({
      role: 'user',
      content: `Your reply could not be used: ${lastError}\nReturn the complete corrected JSON object only.`,
    });
  }
  throw new Error(`Model returned invalid JSON after ${retries + 1} attempts: ${lastError}`);
}

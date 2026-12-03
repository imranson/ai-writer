import { createHash, timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { formats, tones, lengths } from '../shared/writing.ts';
import { buildMessages, GenerationError, type WritingProvider } from './provider.ts';

const requestSchema = z.object({
  format: z.string().refine(id => formats.some(f => f.id === id)),
  brief: z.string().trim().min(1).max(12000),
  notes: z.string().max(30000),
  tone: z.enum(tones), length: z.enum(lengths), model: z.string()
});
interface Config { models: string[]; defaultModel: string; password: string; configured: boolean }
const digest = (value: string) => createHash('sha256').update(value).digest();

export function createApp(provider: WritingProvider, config: Config) {
  const app = new Hono();
  let inFlight = 0;
  app.get('/health', c => c.json({ status: 'ok' }));
  app.get('/api/settings', c => c.json({
    models: config.models, defaultModel: config.defaultModel, requiresPassword: Boolean(config.password), configured: config.configured
  }));
  app.post('/api/draft', bodyLimit({ maxSize: 256 * 1024, onError: c => c.json({ error: 'The writing brief is too large.' }, 413) }), async c => {
    if (c.req.header('content-type')?.split(';')[0] !== 'application/json') return c.json({ error: 'Send a JSON writing brief.' }, 415);
    if (config.password && !timingSafeEqual(digest(config.password), digest(c.req.header('X-Workspace-Password') ?? ''))) return c.json({ error: 'Enter the workspace password to generate a draft.' }, 401);
    const parsed = requestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success || !config.models.includes(parsed.data.model)) return c.json({ error: 'Check the brief, format, and selected model.' }, 400);
    if (inFlight >= 4) return c.json({ error: 'The writing studio is busy. Try again shortly.' }, 429);
    const timeout = AbortSignal.timeout(180000);
    inFlight++;
    try {
      const draft = await provider.generate(parsed.data.model, buildMessages(parsed.data), AbortSignal.any([timeout, c.req.raw.signal]));
      return c.json({ draft }, 200, { 'Cache-Control': 'no-store' });
    } catch (error) {
      if (error instanceof GenerationError) return c.json({ error: error.message }, error.status);
      if (timeout.aborted) return c.json({ error: 'The model timed out. Try a shorter brief or another model.' }, 504);
      return c.json({ error: 'Could not reach Ollama Cloud. Try again.' }, 502);
    } finally { inFlight--; }
  });
  return app;
}

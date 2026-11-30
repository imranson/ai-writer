import path from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { secureHeaders } from 'hono/secure-headers';
import { stream } from 'hono/streaming';
import { z } from 'zod';
import type { AppInfo, ModelInfo, StreamEvent } from '../shared/types.js';
import { WriteRequestSchema } from '../shared/types.js';
import type { AppConfig } from './config.js';
import { markdownToDocx } from './docx.js';
import { ExtractError, extractText, MAX_UPLOAD_BYTES } from './extract.js';
import { type LLM, LLMError } from './ollama.js';
import { buildMessages } from './prompts.js';
import { clientIp, createAuth, createLoginGuard, rateLimit } from './security.js';

const MODELS_TTL = 10 * 60_000;

function invalid(c: Context, err: z.ZodError) {
  const first = err.issues[0];
  const where = first?.path.length ? `${first.path.join('.')}: ` : '';
  return c.json({ error: `Invalid request. ${where}${first?.message ?? ''}`.trim() }, 400);
}

export function createApp({ llm, config, serveWeb = true }: { llm: LLM; config: AppConfig; serveWeb?: boolean }) {
  const app = new Hono();
  const auth = createAuth(config);
  const loginGuard = createLoginGuard();
  const aiLimit = rateLimit(config.rateLimitPerMin);
  let modelsCache: { at: number; models: ModelInfo[] } | null = null;

  async function models(): Promise<ModelInfo[]> {
    if (modelsCache && Date.now() - modelsCache.at < MODELS_TTL) return modelsCache.models;
    let list = await llm.listModels();
    if (config.allowedModels.length) list = list.filter((m) => config.allowedModels.includes(m.name));
    modelsCache = { at: Date.now(), models: list };
    return list;
  }

  function modelAllowed(name: string): boolean {
    return !config.allowedModels.length || config.allowedModels.includes(name) || name === config.defaultModel;
  }

  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:'],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    }),
  );
  app.use('/assets/*', compress());
  app.use('/assets/*', async (c, next) => {
    await next();
    if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable');
  });

  /* ----------------------------------------------------------- public */

  app.get('/api/health', (c) => c.json({ ok: true }));

  app.get('/api/info', (c) =>
    c.json<AppInfo>({
      authRequired: auth.required,
      authenticated: auth.isAuthenticated(c),
      hasApiKey: Boolean(config.ollama.apiKey) || !config.ollama.baseUrl.includes('ollama.com'),
      defaultModel: config.defaultModel,
    }),
  );

  app.post('/api/login', bodyLimit({ maxSize: 10_000 }), async (c) => {
    const ip = clientIp(c);
    if (loginGuard.blocked(ip)) return c.json({ error: 'Too many attempts. Try again in 15 minutes.' }, 429);
    const parsed = z.object({ password: z.string().max(500) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return invalid(c, parsed.error);
    if (!auth.required || auth.login(c, parsed.data.password)) {
      loginGuard.clear(ip);
      return c.json({ ok: true });
    }
    loginGuard.fail(ip);
    return c.json({ error: 'Wrong password.' }, 401);
  });

  app.post('/api/logout', (c) => {
    auth.logout(c);
    return c.json({ ok: true });
  });

  /* -------------------------------------------------------- protected */

  const api = new Hono();
  api.use('*', auth.requireAuth);

  api.get('/models', async (c) => {
    try {
      return c.json({ models: await models(), defaultModel: config.defaultModel });
    } catch (err) {
      return c.json({ models: [{ name: config.defaultModel, capabilities: [] }], defaultModel: config.defaultModel, warning: (err as Error).message });
    }
  });

  api.post('/write', aiLimit, bodyLimit({ maxSize: 4 * 1024 * 1024, onError: (c) => c.json({ error: 'Request too large.' }, 413) }), async (c) => {
    const parsed = WriteRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return invalid(c, parsed.error);
    const req = parsed.data;
    const model = req.model || config.defaultModel;
    if (!modelAllowed(model)) return c.json({ error: `Model "${model}" is not enabled on this server.` }, 400);

    let messages;
    try {
      messages = buildMessages(req);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }

    c.header('Content-Type', 'application/x-ndjson; charset=utf-8');
    c.header('Cache-Control', 'no-cache, no-transform');
    c.header('X-Accel-Buffering', 'no');

    return stream(c, async (s) => {
      const ac = new AbortController();
      s.onAbort(() => ac.abort());
      const send = (e: StreamEvent) => s.write(`${JSON.stringify(e)}\n`);
      // Keeps proxies from closing the connection while a model is thinking.
      const ping = setInterval(() => void send({ t: 'ping' }).catch(() => {}), 15_000);
      // Models stream a few characters per chunk (reasoning can be tens of thousands
      // of chunks), so text is batched into one event per ~60 ms.
      let pending: { t: 'delta' | 'thinking'; text: string } | null = null;
      const flush = async () => {
        const p = pending;
        pending = null;
        if (p) await send(p);
      };
      const batcher = setInterval(() => void flush().catch(() => {}), 60);
      try {
        await send({ t: 'start', model });
        const think = { on: true, low: 'low' as const, off: false, default: undefined }[req.think];
        for await (const chunk of llm.stream({ model, messages, think, temperature: req.temperature, signal: ac.signal })) {
          if (ac.signal.aborted) break;
          if (chunk.type === 'done') {
            await flush();
            const { type: _type, ...stats } = chunk;
            await send({ t: 'done', ...stats });
            continue;
          }
          const t = chunk.type === 'content' ? 'delta' : 'thinking';
          if (pending && pending.t !== t) await flush();
          if (pending) pending.text += chunk.text;
          else pending = { t, text: chunk.text };
          if (pending.text.length > 8192) await flush();
        }
        await flush();
      } catch (err) {
        if (!ac.signal.aborted) {
          const message = err instanceof LLMError ? err.message : 'The model request failed. Please try again.';
          if (!(err instanceof LLMError)) console.error('[write]', err);
          await send({ t: 'error', message }).catch(() => {});
        }
      } finally {
        clearInterval(ping);
        clearInterval(batcher);
      }
    });
  });

  api.post('/extract', aiLimit, bodyLimit({ maxSize: MAX_UPLOAD_BYTES + 100_000, onError: (c) => c.json({ error: 'File too large (max 15 MB).' }, 413) }), async (c) => {
    const body = await c.req.parseBody().catch(() => null);
    const file = body?.file;
    if (!(file instanceof File)) return c.json({ error: 'No file uploaded.' }, 400);
    try {
      const text = await extractText(file.name, new Uint8Array(await file.arrayBuffer()));
      if (!text) return c.json({ error: 'No text found in this file.' }, 422);
      return c.json({ name: file.name, text });
    } catch (err) {
      if (err instanceof ExtractError) return c.json({ error: err.message }, 422);
      console.error('[extract]', err);
      return c.json({ error: 'Could not read this file.' }, 422);
    }
  });

  api.post('/export/docx', bodyLimit({ maxSize: 4 * 1024 * 1024 }), async (c) => {
    const parsed = z
      .object({ markdown: z.string().min(1).max(2_000_000), title: z.string().max(200).default('Document') })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return invalid(c, parsed.error);
    const buf = await markdownToDocx(parsed.data.markdown, parsed.data.title);
    const filename = (parsed.data.title.replace(/[^\w\- ]+/g, '').trim() || 'document').slice(0, 80);
    return new Response(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${filename}.docx"`,
      },
    });
  });

  app.route('/api', api);
  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

  /* ----------------------------------------------------------- static */

  if (serveWeb) {
    const root = path.relative(process.cwd(), config.staticDir) || '.';
    app.use('/*', serveStatic({ root }));
    app.get('*', serveStatic({ root, path: 'index.html' }));
  }

  app.onError((err, c) => {
    console.error('[error]', err);
    return c.json({ error: 'Internal server error' }, 500);
  });

  return app;
}

import path from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { secureHeaders } from 'hono/secure-headers';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import {
  AnalyzeRequestSchema,
  FactsRequestSchema,
  GenerateRequestSchema,
  type PipelineEvent,
  RefineRequestSchema,
  VerifyRequestSchema,
} from '../shared/types.js';
import { checkReferences, crossrefByDoi, findDoiInText, normalizeDoi, openAlexSearch } from './citations/lookup.js';
import { config } from './config.js';
import { markdownToDocx } from './export/docx.js';
import { OllamaClient } from './llm/ollama.js';
import { analyze, extractFacts } from './pipeline/analyze.js';
import type { PipelineDeps } from './pipeline/context.js';
import { runGenerate, runRefine, runVerify } from './pipeline/orchestrate.js';
import {
  authRequired,
  clientIp,
  isAuthenticated,
  login,
  loginBlocked,
  logout,
  rateLimit,
  recordLoginFailure,
  requireAuth,
} from './security.js';
import { extractFileText, MAX_UPLOAD_BYTES } from './sources/parse.js';

const ollama = new OllamaClient(config.ollama);
const app = new Hono();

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
app.use('/api/*', bodyLimit({ maxSize: 40 * 1024 * 1024, onError: (c) => c.json({ error: 'Request too large' }, 413) }));
app.use('/assets/*', compress());

/* --------------------------------------------------------- public routes */

app.get('/api/health', (c) => c.json({ ok: true }));

app.get('/api/session', (c) =>
  c.json({ authRequired: authRequired(), authenticated: isAuthenticated(c), configured: !!config.ollama.apiKey || !config.ollama.baseUrl.includes('ollama.com') }),
);

app.post('/api/login', async (c) => {
  const ip = clientIp(c);
  if (loginBlocked(ip)) return c.json({ error: 'Too many attempts. Try again in 15 minutes.' }, 429);
  const body = await c.req.json().catch(() => ({}));
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!authRequired() || login(c, password)) return c.json({ ok: true });
  recordLoginFailure(ip);
  return c.json({ error: 'Wrong password' }, 401);
});

app.post('/api/logout', (c) => {
  logout(c);
  return c.json({ ok: true });
});

/* -------------------------------------------------------- protected routes */

const api = new Hono();
api.use('*', requireAuth);
const aiLimit = rateLimit(config.rateLimitPerMin);

function bad(c: Context, err: z.ZodError) {
  return c.json({ error: 'Invalid request', issues: err.issues.slice(0, 10).map((i) => `${i.path.join('.')}: ${i.message}`) }, 400);
}

/** Run a pipeline function, streaming its events to the client as SSE. */
function pipelineStream(c: Context, run: (deps: PipelineDeps) => Promise<void>) {
  return streamSSE(c, async (stream) => {
    const ac = new AbortController();
    stream.onAbort(() => ac.abort());
    let chain = Promise.resolve();
    const emit = (e: PipelineEvent) => {
      chain = chain.then(() => (stream.aborted ? undefined : stream.writeSSE({ data: JSON.stringify(e) }))).catch(() => undefined);
    };
    const heartbeat = setInterval(() => {
      chain = chain.then(() => (stream.aborted ? undefined : stream.write(': keepalive\n\n').then(() => undefined))).catch(() => undefined);
    }, 15_000);
    try {
      await run({ llm: ollama, concurrency: config.concurrency, signal: ac.signal, emit });
    } catch (err) {
      if (!ac.signal.aborted) {
        console.error('[pipeline]', err);
        emit({ type: 'error', message: (err as Error).message || 'Unexpected error' });
      }
    } finally {
      clearInterval(heartbeat);
      await chain;
    }
  });
}

api.get('/config', async (c) => {
  let models: string[] = [];
  let modelError: string | undefined;
  try {
    models = await ollama.listModels();
  } catch (e) {
    modelError = (e as Error).message;
  }
  return c.json({ models, modelError, defaults: config.models, webSearch: !!config.ollama.apiKey });
});

api.post('/facts', aiLimit, async (c) => {
  const parsed = FactsRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return bad(c, parsed.error);
  const { source, settings } = parsed.data;
  return pipelineStream(c, async (deps) => {
    deps.emit({ type: 'stage', stage: 'facts', message: `Extracting facts from "${source.name}"` });
    const kind = source.name === 'Your answers' ? 'answers' : 'source';
    const r = await extractFacts(deps, settings, source, kind);
    deps.emit({ type: 'facts', facts: r.facts, dropped: r.dropped });
  });
});

api.post('/analyze', aiLimit, async (c) => {
  const parsed = AnalyzeRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return bad(c, parsed.error);
  return pipelineStream(c, async (deps) => {
    const analysis = await analyze(deps, parsed.data);
    deps.emit({ type: 'analysis', analysis });
  });
});

api.post('/generate', aiLimit, async (c) => {
  const parsed = GenerateRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return bad(c, parsed.error);
  return pipelineStream(c, async (deps) => {
    const version = await runGenerate(deps, parsed.data);
    deps.emit({ type: 'result', version });
  });
});

api.post('/refine', aiLimit, async (c) => {
  const parsed = RefineRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return bad(c, parsed.error);
  return pipelineStream(c, async (deps) => {
    const { allRequirements, ...version } = await runRefine(deps, parsed.data);
    deps.emit({ type: 'requirements', requirements: allRequirements });
    deps.emit({ type: 'result', version });
  });
});

api.post('/verify', aiLimit, async (c) => {
  const parsed = VerifyRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return bad(c, parsed.error);
  return pipelineStream(c, async (deps) => {
    const version = await runVerify(deps, parsed.data);
    deps.emit({ type: 'result', version });
  });
});

/* ------------------------------------------------------------- sources */

api.post('/sources/parse', async (c) => {
  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: 'Expected multipart form data' }, 400);
  const files = form.getAll('files').filter((f): f is File => typeof f !== 'string');
  if (files.length === 0) return c.json({ error: 'No files uploaded' }, 400);
  const results = await Promise.all(
    files.slice(0, 20).map(async (f) => {
      try {
        if (f.size > MAX_UPLOAD_BYTES) throw new Error(`${f.name} is larger than 20 MB`);
        const content = await extractFileText(f.name, new Uint8Array(await f.arrayBuffer()));
        return { name: f.name, content, doi: findDoiInText(content) ?? undefined };
      } catch (e) {
        return { name: f.name, error: (e as Error).message };
      }
    }),
  );
  return c.json({ results });
});

const UrlBody = z.object({ url: z.string().url().max(2000) });
api.post('/sources/fetch', aiLimit, async (c) => {
  const parsed = UrlBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return bad(c, parsed.error);
  if (!/^https?:\/\//i.test(parsed.data.url)) return c.json({ error: 'Only http(s) URLs are supported' }, 400);
  try {
    const page = await ollama.webFetch(parsed.data.url);
    if (!page.content.trim()) return c.json({ error: 'The page returned no readable text.' }, 422);
    return c.json({ title: page.title, content: page.content, url: parsed.data.url });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502);
  }
});

const QueryBody = z.object({ query: z.string().min(2).max(500) });
api.post('/search/web', aiLimit, async (c) => {
  const parsed = QueryBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return bad(c, parsed.error);
  try {
    return c.json({ results: await ollama.webSearch(parsed.data.query, 10) });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502);
  }
});

api.post('/search/scholarly', aiLimit, async (c) => {
  const parsed = QueryBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return bad(c, parsed.error);
  try {
    return c.json({ results: await openAlexSearch(parsed.data.query, 15, config.lookup) });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502);
  }
});

api.post('/citations/doi', async (c) => {
  const parsed = z.object({ doi: z.string().min(4).max(300) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return bad(c, parsed.error);
  const doi = normalizeDoi(parsed.data.doi);
  if (!doi) return c.json({ error: 'That does not look like a DOI (expected 10.xxxx/...)' }, 400);
  try {
    const hit = await crossrefByDoi(doi, config.lookup);
    if (!hit) return c.json({ error: `DOI ${doi} was not found in Crossref.` }, 404);
    return c.json(hit);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502);
  }
});

api.post('/citations/check', aiLimit, async (c) => {
  const parsed = z.object({ text: z.string().min(10).max(100_000) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return bad(c, parsed.error);
  return c.json({ results: await checkReferences(parsed.data.text, config.lookup) });
});

/* -------------------------------------------------------------- export */

const ExportBody = z.object({ markdown: z.string().max(2_000_000), bibliography: z.array(z.string()).default([]), title: z.string().max(200).default('Document') });
api.post('/export/docx', async (c) => {
  const parsed = ExportBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return bad(c, parsed.error);
  const buf = await markdownToDocx(parsed.data.markdown, parsed.data.bibliography, parsed.data.title);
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

/* -------------------------------------------------------------- static */

const root = path.relative(process.cwd(), config.staticDir) || '.';
app.use('/*', serveStatic({ root }));
app.get('*', serveStatic({ root, path: 'index.html' }));

app.onError((err, c) => {
  console.error('[error]', err);
  return c.json({ error: 'Internal server error' }, 500);
});

/* --------------------------------------------------------------- start */

const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, (info) => {
  console.log(`AI Writer listening on http://localhost:${info.port}`);
  if (!config.ollama.apiKey && config.ollama.baseUrl.includes('ollama.com')) console.warn('⚠ OLLAMA_API_KEY is not set — model calls will fail.');
  if (!authRequired()) console.warn('⚠ APP_PASSWORD is not set — anyone with the URL can use your Ollama credits.');
  if (authRequired() && !config.sessionSecret) console.warn('⚠ SESSION_SECRET is not set — deriving one from APP_PASSWORD.');
  ollama
    .listModels()
    .then((models) => {
      for (const [role, name] of Object.entries(config.models)) {
        if (models.length && !models.includes(name)) console.warn(`⚠ Default ${role} model "${name}" is not in the Ollama model list. Available: ${models.slice(0, 30).join(', ')}`);
      }
    })
    .catch((e) => console.warn(`⚠ Could not list Ollama models: ${(e as Error).message}`));
});

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}

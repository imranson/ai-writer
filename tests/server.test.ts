import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.js';
import type { AppConfig } from '../server/config.js';
import { markdownToDocx } from '../server/docx.js';
import { extractText } from '../server/extract.js';
import { type LLM, type LLMChunk, OllamaClient, type StreamOptions, ThinkSplitter } from '../server/ollama.js';
import type { StreamEvent } from '../shared/types.js';

const baseConfig: AppConfig = {
  port: 0,
  isProd: false,
  ollama: { baseUrl: 'https://ollama.com', apiKey: 'test' },
  defaultModel: 'glm-5.3',
  allowedModels: [],
  appPassword: '',
  sessionSecret: '',
  rateLimitPerMin: 100,
  staticDir: '/nonexistent',
};

class FakeLLM implements LLM {
  calls: StreamOptions[] = [];
  constructor(private chunks: LLMChunk[] = [{ type: 'content', text: '# Hello' }, { type: 'done', outputTokens: 2 }]) {}
  async *stream(o: StreamOptions) {
    this.calls.push(o);
    for (const c of this.chunks) yield c;
  }
  async listModels() {
    return [
      { name: 'glm-5.3', capabilities: ['completion'] },
      { name: 'kimi-k3', capabilities: ['completion'] },
    ];
  }
}

function app(llm: LLM = new FakeLLM(), cfg: Partial<AppConfig> = {}) {
  return createApp({ llm, config: { ...baseConfig, ...cfg }, serveWeb: false });
}

const brief = { formatId: 'cv', fields: { targetRole: 'Data Analyst', experience: 'Acme Ltd 2021–2024' }, length: { preset: 'short' } };

async function events(res: Response): Promise<StreamEvent[]> {
  return (await res.text())
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as StreamEvent);
}

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), path };
}

describe('API', () => {
  it('health and info are public', async () => {
    const a = app(new FakeLLM(), { appPassword: 'pw' });
    expect((await a.request('/api/health')).status).toBe(200);
    const info = await (await a.request('/api/info')).json();
    expect(info).toMatchObject({ authRequired: true, authenticated: false, defaultModel: 'glm-5.3' });
  });

  it('streams a draft as NDJSON events', async () => {
    const llm = new FakeLLM();
    const r = post('/api/write', { task: 'draft', brief });
    const res = await app(llm).request(r.path, r);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/x-ndjson');
    const ev = await events(res);
    expect(ev[0]).toEqual({ t: 'start', model: 'glm-5.3' });
    expect(ev).toContainEqual({ t: 'delta', text: '# Hello' });
    expect(ev.at(-1)).toMatchObject({ t: 'done', outputTokens: 2 });
    const system = llm.calls[0].messages[0].content;
    expect(system).toContain('CV / Résumé');
    expect(system).toContain('about 350 words');
    expect(llm.calls[0].messages[1].content).toContain('Data Analyst');
  });

  it('batches many tiny chunks into few events without losing text', async () => {
    const chunks: LLMChunk[] = [
      ...Array.from({ length: 5000 }, () => ({ type: 'thinking' as const, text: 'th ' })),
      ...Array.from({ length: 300 }, (_, i) => ({ type: 'content' as const, text: `w${i} ` })),
      { type: 'done' },
    ];
    const r = post('/api/write', { task: 'draft', brief });
    const ev = await events(await app(new FakeLLM(chunks)).request(r.path, r));
    const thinking = ev.filter((e) => e.t === 'thinking');
    const deltas = ev.filter((e) => e.t === 'delta');
    expect(thinking.length).toBeLessThan(10);
    expect(thinking.map((e) => (e as { text: string }).text).join('')).toBe('th '.repeat(5000));
    expect(deltas.map((e) => (e as { text: string }).text).join('')).toBe(Array.from({ length: 300 }, (_, i) => `w${i} `).join(''));
    expect(ev.at(-1)?.t).toBe('done');
  });

  it('maps the reasoning setting to the think flag', async () => {
    const llm = new FakeLLM();
    const a = app(llm);
    for (const think of ['on', 'off', 'default', 'low']) {
      const r = post('/api/write', { task: 'draft', brief, think });
      await (await a.request(r.path, r)).text();
    }
    expect(llm.calls.map((c) => c.think)).toEqual([true, false, undefined, 'low']);
  });

  it('reports model errors as a stream event', async () => {
    const llm: LLM = {
      async *stream() {
        throw new (await import('../server/ollama.js')).LLMError('Model "x" was not found on Ollama.');
      },
      listModels: async () => [],
    };
    const r = post('/api/write', { task: 'draft', brief });
    const ev = await events(await app(llm).request(r.path, r));
    expect(ev.at(-1)).toEqual({ t: 'error', message: 'Model "x" was not found on Ollama.' });
  });

  it('rejects invalid requests', async () => {
    const a = app();
    let r = post('/api/write', { task: 'nope' });
    expect((await a.request(r.path, r)).status).toBe(400);
    r = post('/api/write', { task: 'draft', brief, model: 'bad model; rm -rf' });
    expect((await a.request(r.path, r)).status).toBe(400);
    r = post('/api/write', { task: 'section', brief, outline: '## Only one', sectionIndex: 5 });
    const res = await a.request(r.path, r);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/no section 6/);
  });

  it('enforces the model allowlist', async () => {
    const a = app(new FakeLLM(), { allowedModels: ['kimi-k3'] });
    const r = post('/api/write', { task: 'draft', brief, model: 'gpt-oss:120b' });
    expect((await a.request(r.path, r)).status).toBe(400);
    const models = await (await a.request('/api/models')).json();
    expect(models.models.map((m: { name: string }) => m.name)).toEqual(['kimi-k3']);
  });

  it('requires a password when APP_PASSWORD is set', async () => {
    const a = app(new FakeLLM(), { appPassword: 'secret' });
    expect((await a.request('/api/models')).status).toBe(401);
    let r = post('/api/login', { password: 'wrong' });
    expect((await a.request(r.path, r)).status).toBe(401);
    r = post('/api/login', { password: 'secret' });
    const res = await a.request(r.path, r);
    expect(res.status).toBe(200);
    const cookie = res.headers.get('set-cookie')!.split(';')[0];
    expect((await a.request('/api/models', { headers: { Cookie: cookie } })).status).toBe(200);
    expect((await a.request('/api/models', { headers: { Cookie: 'aw_session=9999999999.forged' } })).status).toBe(401);
  });

  it('rate-limits AI endpoints per IP', async () => {
    const a = app(new FakeLLM(), { rateLimitPerMin: 2 });
    const statuses = [];
    for (let i = 0; i < 3; i++) {
      const r = post('/api/write', { task: 'draft', brief }, { 'X-Forwarded-For': '1.2.3.4' });
      const res = await a.request(r.path, r);
      await res.text();
      statuses.push(res.status);
    }
    expect(statuses).toEqual([200, 200, 429]);
  });

  it('extracts text from uploaded files', async () => {
    const form = new FormData();
    form.append('file', new File(['<h1>Job</h1><p>Analyst &amp; more</p><script>x()</script>'], 'ad.html', { type: 'text/html' }));
    const res = await app().request('/api/extract', { method: 'POST', body: form });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: 'ad.html', text: 'Job\nAnalyst & more' });
    const bad = new FormData();
    bad.append('file', new File(['x'], 'image.png'));
    expect((await app().request('/api/extract', { method: 'POST', body: bad })).status).toBe(422);
  });

  it('exports Word documents', async () => {
    const r = post('/api/export/docx', { markdown: '# T\n\nHello', title: 'My CV' });
    const res = await app().request(r.path, r);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('My CV.docx');
    const buf = new Uint8Array(await res.arrayBuffer());
    expect(String.fromCharCode(buf[0], buf[1])).toBe('PK');
  });
});

describe('ThinkSplitter', () => {
  it('routes inline <think> blocks split across chunks', () => {
    const s = new ThinkSplitter();
    const out = ['  <thi', 'nk>plan', 'ning</th', 'ink>\n\n# Ti', 'tle'].flatMap((c) => s.push(c)).concat(s.flush());
    const thinking = out.filter((c) => c.type === 'thinking').map((c) => (c as { text: string }).text).join('');
    const content = out.filter((c) => c.type === 'content').map((c) => (c as { text: string }).text).join('');
    expect(thinking).toBe('planning');
    expect(content).toBe('# Title');
  });

  it('passes ordinary content straight through', () => {
    const s = new ThinkSplitter();
    const out = ['<div>', ' hi'].flatMap((c) => s.push(c)).concat(s.flush());
    expect(out.map((c) => (c as { text: string }).text).join('')).toBe('<div> hi');
  });
});

describe('OllamaClient', () => {
  afterEach(() => vi.unstubAllGlobals());

  function ndjson(lines: object[]): Response {
    const text = lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
    const bytes = new TextEncoder().encode(text);
    const body = new ReadableStream({
      start(ctrl) {
        // Split mid-line to exercise buffering.
        ctrl.enqueue(bytes.slice(0, 17));
        ctrl.enqueue(bytes.slice(17));
        ctrl.close();
      },
    });
    return new Response(body, { status: 200 });
  }

  it('streams thinking, content and final stats, with the API key', async () => {
    const fetchMock = vi.fn(async () =>
      ndjson([
        { message: { thinking: 'hmm' }, done: false },
        { message: { content: 'Hello ' }, done: false },
        { message: { content: 'world' }, done: false },
        { message: { content: '' }, done: true, done_reason: 'length', eval_count: 5, prompt_eval_count: 9, total_duration: 2_340_000_000 },
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = new OllamaClient({ baseUrl: 'https://ollama.com', apiKey: 'k' });
    const out: LLMChunk[] = [];
    for await (const c of client.stream({ model: 'glm-5.3', messages: [{ role: 'user', content: 'hi' }], think: false })) out.push(c);
    expect(out).toEqual([
      { type: 'thinking', text: 'hmm' },
      { type: 'content', text: 'Hello ' },
      { type: 'content', text: 'world' },
      { type: 'done', promptTokens: 9, outputTokens: 5, seconds: 2.3, truncated: true },
    ]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://ollama.com/api/chat');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer k');
    expect(JSON.parse(init.body as string)).toMatchObject({ model: 'glm-5.3', stream: true, think: false });
  });

  it('retries without the think flag if a model rejects it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: '"glm" does not support thinking' }), { status: 400 }))
      .mockResolvedValueOnce(ndjson([{ message: { content: 'ok' }, done: true }]));
    vi.stubGlobal('fetch', fetchMock);
    const client = new OllamaClient({ baseUrl: 'https://ollama.com', apiKey: 'k' });
    const out: LLMChunk[] = [];
    for await (const c of client.stream({ model: 'glm', messages: [], think: true })) out.push(c);
    expect(out[0]).toEqual({ type: 'content', text: 'ok' });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).not.toHaveProperty('think');
  });

  it('explains auth and missing-model errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"unauthorized"}', { status: 401 })));
    const client = new OllamaClient({ baseUrl: 'https://ollama.com', apiKey: 'bad' });
    await expect(async () => {
      for await (const _ of client.stream({ model: 'm', messages: [] }));
    }).rejects.toThrow(/API key/);
  });

  it('lists only text-generation models', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ models: [{ name: 'z', capabilities: ['completion'] }, { name: 'clef', capabilities: ['decision'] }, { name: 'a', capabilities: ['completion', 'thinking'] }] })),
    );
    const client = new OllamaClient({ baseUrl: 'https://ollama.com', apiKey: '' });
    expect((await client.listModels()).map((m) => m.name)).toEqual(['a', 'z']);
  });
});

describe('docx + extract', () => {
  it('converts rich markdown without throwing', async () => {
    const md = `# Title\n\nSome **bold**, *italic*, \`code\` and a [link](https://example.com) & ampersand.\n\n## List\n\n- one\n- two\n  - nested\n\n1. first\n2. second\n\n> quote\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n---\n\n\`\`\`\ncode block\n\`\`\``;
    const buf = await markdownToDocx(md, 'T');
    expect(buf.length).toBeGreaterThan(1000);
  });

  it('extracts plain text and rejects binaries', async () => {
    expect(await extractText('notes.md', new TextEncoder().encode('# Hi\r\n\r\n\r\n\r\nthere  you'))).toBe('# Hi\n\nthere you');
    await expect(extractText('x.txt', new Uint8Array([0, 1, 2, 0, 0]))).rejects.toThrow(/binary/);
  });
});

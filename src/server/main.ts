import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app.ts';
import { ollamaCloud } from './provider.ts';

const defaultModel = process.env.OLLAMA_MODEL?.trim() || 'gpt-oss:20b';
const models = [...new Set([defaultModel, ...(process.env.ALLOWED_MODELS ?? 'gpt-oss:20b,gpt-oss:120b').split(',').map(s => s.trim()).filter(Boolean)])];
const apiKey = process.env.OLLAMA_API_KEY?.trim() ?? '';
const app = createApp(ollamaCloud(apiKey), { defaultModel, models, configured: Boolean(apiKey), password: process.env.APP_PASSWORD ?? '' });
app.use('/*', serveStatic({ root: './build/web' }));
const server = serve({ fetch: app.fetch, port: Number(process.env.PORT || 8787), hostname: '0.0.0.0' }, info => console.log('Folio listening on port ' + info.port));
process.on('SIGTERM', () => server.close());

import { fileURLToPath } from 'node:url';
import path from 'node:path';

const env = process.env;

function parseThink(v?: string): boolean | string | undefined {
  if (!v) return undefined;
  if (v === 'true') return true;
  if (v === 'false') return false;
  return v;
}

const here = path.dirname(fileURLToPath(import.meta.url));

export const config = {
  port: Number(env.PORT ?? 8787),
  isProd: env.NODE_ENV === 'production',
  ollama: {
    baseUrl: (env.OLLAMA_BASE_URL ?? 'https://ollama.com').replace(/\/+$/, ''),
    webUrl: (env.OLLAMA_WEB_URL ?? 'https://ollama.com').replace(/\/+$/, ''),
    apiKey: env.OLLAMA_API_KEY ?? '',
    think: parseThink(env.OLLAMA_THINK),
    numCtx: env.OLLAMA_NUM_CTX ? Number(env.OLLAMA_NUM_CTX) : undefined,
    formatJson: env.OLLAMA_FORMAT_JSON === 'true',
  },
  models: {
    writer: env.MODEL_WRITER ?? 'glm-5.3',
    verifier: env.MODEL_VERIFIER ?? 'kimi-k3',
    analyzer: env.MODEL_ANALYZER ?? env.MODEL_VERIFIER ?? 'kimi-k3',
  },
  appPassword: env.APP_PASSWORD ?? '',
  sessionSecret: env.SESSION_SECRET ?? '',
  rateLimitPerMin: Number(env.RATE_LIMIT_PER_MIN ?? 30),
  concurrency: Math.max(1, Number(env.LLM_CONCURRENCY ?? 4)),
  lookup: { contactEmail: env.CONTACT_EMAIL ?? '', openAlexKey: env.OPENALEX_API_KEY ?? '' },
  // dist/server/config.js → dist/web ; server/config.ts (dev) → dist/web
  staticDir: path.resolve(here, here.includes(`${path.sep}dist${path.sep}`) ? '../web' : '../dist/web'),
};

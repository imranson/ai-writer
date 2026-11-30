import path from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.env;
const here = path.dirname(fileURLToPath(import.meta.url));

function list(v?: string): string[] {
  return (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface AppConfig {
  port: number;
  isProd: boolean;
  ollama: { baseUrl: string; apiKey: string; numCtx?: number };
  defaultModel: string;
  /** If non-empty, users may only pick these models. */
  allowedModels: string[];
  appPassword: string;
  sessionSecret: string;
  rateLimitPerMin: number;
  staticDir: string;
}

export function loadConfig(): AppConfig {
  return {
    port: Number(env.PORT ?? 8787),
    isProd: env.NODE_ENV === 'production',
    ollama: {
      baseUrl: (env.OLLAMA_BASE_URL ?? 'https://ollama.com').replace(/\/+$/, ''),
      apiKey: env.OLLAMA_API_KEY ?? '',
      numCtx: env.OLLAMA_NUM_CTX ? Number(env.OLLAMA_NUM_CTX) : undefined,
    },
    defaultModel: env.OLLAMA_MODEL || 'glm-5.3',
    allowedModels: list(env.ALLOWED_MODELS),
    appPassword: env.APP_PASSWORD ?? '',
    sessionSecret: env.SESSION_SECRET ?? '',
    rateLimitPerMin: Number(env.RATE_LIMIT_PER_MIN ?? 40),
    // dist/server/config.js → dist/web ; server/config.ts (dev) → dist/web
    staticDir: path.resolve(here, here.includes(`${path.sep}dist${path.sep}`) ? '../web' : '../dist/web'),
  };
}

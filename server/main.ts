import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { OllamaClient } from './ollama.js';

const config = loadConfig();
const llm = new OllamaClient(config.ollama);
const app = createApp({ llm, config });

const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, (info) => {
  console.log(`AI Writer listening on http://localhost:${info.port}`);
  if (!config.ollama.apiKey && config.ollama.baseUrl.includes('ollama.com')) console.warn('⚠ OLLAMA_API_KEY is not set: writing will fail until it is.');
  if (!config.appPassword) console.warn('⚠ APP_PASSWORD is not set: anyone with the URL can use your Ollama credits.');
  else if (!config.sessionSecret) console.warn('⚠ SESSION_SECRET is not set: deriving one from APP_PASSWORD.');
  llm
    .listModels()
    .then((models) => {
      if (models.length && !models.some((m) => m.name === config.defaultModel)) {
        console.warn(`⚠ Default model "${config.defaultModel}" is not offered by Ollama. Set OLLAMA_MODEL to one of: ${models.map((m) => m.name).join(', ')}`);
      }
    })
    .catch((err) => console.warn(`⚠ Could not list Ollama models: ${(err as Error).message}`));
});

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}

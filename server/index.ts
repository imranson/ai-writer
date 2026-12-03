import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { generateDocument } from './ollama';
import { DEFAULT_MODEL } from '../src/lib/config';

const app = express();
const port = Number(process.env.PORT || 3001);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', model: process.env.OLLAMA_MODEL || DEFAULT_MODEL, configured: Boolean(process.env.OLLAMA_API_KEY) });
});

const generateSchema = z.object({
  prompt: z.string().trim().min(3).max(20_000),
  mode: z.enum(['create', 'refine']),
  sourceDraft: z.string().max(100_000).optional(),
  currentDocument: z.object({ title: z.string(), html: z.string(), css: z.string() }).optional(),
  format: z.string().max(50),
  style: z.string().max(50),
  customStyle: z.string().max(3000).optional(),
  pageLimit: z.number().int().min(1).max(30),
  model: z.string().max(120).optional(),
});

app.post('/api/generate', async (req, res) => {
  const parsed = generateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please add a little more detail to your brief and check the document settings.' });
    return;
  }
  try {
    const document = await generateDocument(parsed.data);
    res.json(document);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const errors: Record<string, [number, string]> = {
      OLLAMA_NOT_CONFIGURED: [503, 'AI generation is not configured yet. Add your OLLAMA_API_KEY to the environment.'],
      OLLAMA_AUTH: [502, 'Ollama Cloud could not authenticate. Please check your API key.'],
      OLLAMA_RATE_LIMIT: [429, 'The model is busy right now. Please wait a moment and try again.'],
      OLLAMA_UNAVAILABLE: [502, 'Ollama Cloud is unavailable right now. Your work is saved—please try again shortly.'],
    };
    const [status, responseMessage] = errors[message] || [500, message || 'Something went wrong. Your work is safe; please try again.'];
    res.status(status).json({ error: responseMessage });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(__dirname, '../dist');
  app.use(express.static(dist));
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(port, '0.0.0.0', () => console.log(`Forme server listening on http://localhost:${port}`));

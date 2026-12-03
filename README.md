# Forme — AI writing studio

A general-purpose AI writing app built with React, TypeScript, Express, and Ollama Cloud. Every document uses the same flexible pipeline: a writing brief, a format, a visual style, and an optional page limit become editable semantic HTML and scoped CSS.

## Features

- **Create or refine** — start from a brief, edit directly, paste a draft, or refine the current document.
- **One adaptable architecture** — CVs, research papers, reports, essays, proposals, letters, and articles are data-driven format definitions, not separate interfaces.
- **Editable HTML and CSS** — switch between the visual document and its source at any time.
- **Visual direction** — reusable style presets plus free-form design instructions.
- **Length controls** — set an A4 maximum page count (1–30 pages).
- **PDF output** — open a clean print view and choose **Save as PDF**. HTML download is also included.
- **Local workspace** — documents and model preferences persist in browser local storage.
- **Safe server integration** — the Ollama API key remains server-side; generated markup is sanitised.

## Run locally

Requirements: Node.js 20 or newer.

```bash
npm install
cp .env.example .env
# Add your Ollama Cloud API key to .env
npm run dev
```

Open `http://localhost:5173`. The Vite development server proxies `/api` to Express on port `3001`.

Create an API key in your Ollama account, then configure:

```env
OLLAMA_API_KEY=your_key_here
OLLAMA_MODEL=gemma4:31b
# Optional; defaults to https://ollama.com
OLLAMA_BASE_URL=https://ollama.com
PORT=3001
```

You can change the model in **Preferences** without changing the document architecture. Available models depend on your Ollama account.

## Production

```bash
npm run build
npm start
```

Express serves the compiled Vite app and API from the same origin. The app listens on `0.0.0.0` and respects Railway's `PORT` variable.

## Deploy to Railway

1. Push this repository to GitHub and create a Railway project from it.
2. Railway detects Node.js and uses the included `railway.json` Nixpacks configuration.
3. Add `OLLAMA_API_KEY` as a Railway variable. Optionally set `OLLAMA_MODEL`.
4. Deploy. Railway runs `npm run build`, then `npm start`.
5. The health check is available at `/api/health`.

No database or separate frontend service is required. Browser storage keeps drafts on the user's current device; connect a persistent database before adding accounts or cross-device sync.

## Project structure

```text
src/
  components/       Shared sidebar, writing controls, and document editor
  lib/config.ts     Data-driven formats and visual style registry
  lib/types.ts      Shared API and document contracts
  App.tsx           Workspace state, persistence, generation, and export
server/
  index.ts          Express API, validation, static hosting, health check
  ollama.ts         Ollama Cloud request, prompting, and HTML/CSS cleanup
```

## Commands

- `npm run dev` — run the client and API with hot reload
- `npm run check` — TypeScript checks
- `npm run build` — production client build
- `npm start` — production server
- `npm test` — run tests

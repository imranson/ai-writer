# AI Writer

A general-purpose AI writing app built with TypeScript and **Ollama Cloud** models, ready to deploy on **Railway**.

Pick a format (CV, cover letter, research paper, essay, report, email, blog post, press release, speech, story and more), fill in a short brief, add any reference material, and the app writes the document. Each format follows the conventions of that kind of document. You can then refine the whole document or just a selected passage, and export it.

## Features

- **19 formats** in six groups:
  - Career: CV/résumé, cover letter, personal statement (including the 2026 UCAS three-question format), LinkedIn profile.
  - Academic: research paper, essay, literature review, abstract.
  - Business: report, business proposal, email.
  - Marketing: blog post, social media post, product description, press release.
  - Creative: speech, short story.
  - General: "anything else".

  Each format has its own form fields, length presets and expert writing guidance. Formats are defined in [`shared/formats.ts`](shared/formats.ts). Adding one is a single entry there.
- **Grounded writing.** For factual formats, the model may use only facts from your brief and reference material. Missing details become highlighted `[placeholders]`, and sources it is not given are never cited (`[citation needed]` is used instead). Citation styles: APA, MLA, Harvard, Chicago, IEEE and Vancouver.
- **Reference material**: upload PDF, DOCX, TXT, Markdown, HTML or CSV files, or paste text, such as an old CV, a job advert, notes, papers or data.
- **Outline first** (on by default for papers, literature reviews and reports): generate an outline and edit it, then write. Long documents (about 1,800+ words) are written section by section, which keeps quality high and avoids output limits.
- **Refine**: quick actions (Improve, Shorter, Longer, More formal, More casual, Simplify, Fix grammar, Continue) or any instruction you type. Select text in the preview or the editor to change just that passage.
- **Live streaming**, with the model's reasoning shown while it thinks, and a Stop button.
- **Versions**: every AI change keeps the previous text, so you can restore it.
- **Export**: copy as formatted text (pastes cleanly into Word, Google Docs or email), copy Markdown, download `.docx` or `.md`, or print / save as PDF.
- **Settings**: choose any Ollama Cloud model, set reasoning on, off or default, and set creativity (temperature).
- Documents are stored in the browser (IndexedDB), so the server needs no database.
- Optional password gate, per-IP rate limits, strict CSP, and an optional model allowlist.

## Run locally

```bash
cp .env.example .env        # set OLLAMA_API_KEY (https://ollama.com/settings/keys)
npm install
npm run dev                 # web on http://localhost:5173, API on :8787
npm test                    # unit + API tests (no API key needed)
```

To use a local Ollama instead of Ollama Cloud, set `OLLAMA_BASE_URL=http://localhost:11434` and use local model names or `:cloud` model names.

## Deploy on Railway

1. Push this repo to GitHub. In Railway, choose **New Project → Deploy from GitHub repo**. [`railway.json`](railway.json) tells Railway to build with the `Dockerfile` and to health-check `/api/health`.
2. Under **Variables**, set:
   - `OLLAMA_API_KEY` (required)
   - `APP_PASSWORD` (strongly recommended: without it, anyone with the URL can use your Ollama usage)
   - `SESSION_SECRET`, e.g. from `openssl rand -hex 32`
   - optionally `OLLAMA_MODEL`, `ALLOWED_MODELS` and `RATE_LIMIT_PER_MIN`
3. Under **Settings → Networking**, click **Generate Domain**.

Railway sets `PORT` itself. You can also deploy from your machine with the Railway CLI: `railway init`, then `railway up`.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `OLLAMA_API_KEY` | — | Ollama Cloud API key |
| `APP_PASSWORD` | — | Password needed to use the app |
| `SESSION_SECRET` | derived from password | HMAC key for session cookies |
| `OLLAMA_MODEL` | `glm-5.3` | Default model (see `curl https://ollama.com/api/tags`) |
| `ALLOWED_MODELS` | all | Comma-separated models users may choose |
| `RATE_LIMIT_PER_MIN` | `40` | Per-IP limit on AI requests |
| `OLLAMA_BASE_URL` | `https://ollama.com` | Ollama API host |
| `OLLAMA_NUM_CTX` | — | Context size (local models only) |

At startup the server warns if `OLLAMA_MODEL` isn't offered by Ollama.

## How it works

```
web (React + Vite)                         server (Hono on Node)                Ollama Cloud
──────────────────                         ─────────────────────                ────────────
brief + references ──POST /api/write──▶ zod validation → prompt builder ──▶ /api/chat (stream)
 (task: outline | draft | section |        (format guidance, grounding        │
        revise | continue)                  rules, citation rules)            │
live preview ◀──── NDJSON events ◀──── thinking / delta / done / ping ◀───────┘
```

- **Prompts are built on the server** from the format registry. The client sends only the brief and the task, never a system prompt.
- **Long documents**: the client asks for an outline, then calls `task: "section"` once per section with the text written so far. This keeps each request short, so it is robust to proxy timeouts.
- Reference text is wrapped in tags and marked as data, not instructions, to reduce prompt injection from uploaded files.

```
server/   app.ts (routes) · ollama.ts (streaming client) · prompts.ts · docx.ts · extract.ts · security.ts
shared/   formats.ts (format registry) · outline.ts · types.ts (zod schemas) · limits.ts
web/src/  App.tsx · components/ (BriefPanel, DocumentPanel, Gallery, Sidebar, Settings…) · store.ts · api.ts
tests/    API, streaming client, prompts, outline, DOCX and file extraction
```

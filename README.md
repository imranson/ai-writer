# Folio writing studio

Folio is a general-purpose TypeScript writing app backed by Ollama Cloud. Use the same writing desk for a CV, research paper, article, or a format you describe yourself. Set a brief, audience, tone, and length. Add reference material, generate a draft, then edit, copy, or download it as Markdown.

## Run locally

Use Node.js 22.13 or newer and an Ollama Cloud API key. On a new checkout, create a local environment file and set `OLLAMA_API_KEY` in it. [Ollama Cloud authentication](https://docs.ollama.com/cloud/api)

```sh
npm ci
cp -n .env.example .env
npm run dev
```

Open `http://localhost:8787`. Development mode rebuilds TypeScript changes automatically. Refresh the browser to see client changes. To run the production build locally, use `npm run build` followed by `npm start`. Run `npm test` for the API and shared-format checks.

## Deploy on Railway

1. Push the project to a Git repository and connect it as a Railway service. Railway builds the root Dockerfile. [Railway Dockerfile builds](https://docs.railway.com/builds/dockerfiles)
2. In the service variables, set `OLLAMA_API_KEY`. Set `APP_PASSWORD` if you want to restrict generation to people who know the shared password. With an empty password, visitors can generate using the service's key.
3. Deploy and generate a domain in Railway's networking settings. The server listens on `0.0.0.0` using Railway's injected `PORT`. The deployment health check uses `GET /health`.

| Variable | Purpose |
| --- | --- |
| `OLLAMA_API_KEY` | Server-side bearer token for Ollama Cloud. |
| `OLLAMA_MODEL` | Initially selected model. Defaults to `gpt-oss:20b`. |
| `ALLOWED_MODELS` | Comma-separated additional model IDs for the selector. Defaults to `gpt-oss:20b,gpt-oss:120b`. The default model is always available in the selector. |
| `APP_PASSWORD` | Optional shared generation password. The browser holds it in memory for the current session. |
| `PORT` | HTTP port. Defaults to 8787. |

## Architecture

- **Format registry** — `src/shared/writing.ts` defines format metadata, writing guidance, and the common brief. Adding a format takes one registry entry. For a one-off format, choose General writing and describe it in the brief.
- **Generation API** — `src/server/app.ts` validates every request through the same schema and sends it through `POST /api/draft`. The server enforces allowed models, a request timeout, and a per-process concurrency limit.
- **Provider boundary** — `src/server/provider.ts` builds the messages and implements the small `WritingProvider` interface. Supply another implementation to `createApp` to change the model service.
- **Writing workspace** — `src/web/` contains the shared form, editable Markdown preview, and document library. Generated Markdown is sanitised before rendering. The writing desk keeps the current draft during a failed or cancelled generation.
- **Storage** — Briefs and drafts are saved in this browser's local storage. They persist across reloads on the same origin. Clearing browser data removes them. Markdown downloads provide a portable copy. Generation sends the brief, settings, and reference notes to Ollama Cloud through the server.

For a research paper, paste source excerpts and bibliographic details into Reference notes. The prompt asks the model to mark unsupported claims. Review references and factual claims in the resulting draft.

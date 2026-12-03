# Folio

Folio is a TypeScript writing studio with a rich-text editor and an Ollama Cloud writing assistant. A document format is a text value in a shared writing brief. Choose a preset such as a CV, research paper or essay, or enter a custom format.

## Run locally

Use Node.js 22.12 or later.

```sh
npm ci
cp .env.example .env
npm run dev
```

Open <http://localhost:3000>. Run the writing-contract and provider checks with `npm test`. To test the production build, run `npm run build` followed by `npm start`.

## Write and revise

- Choose **New document** to start with an empty editor. **Documents → Import document** accepts Markdown, HTML and plain text.
- In **Compose**, enter a brief, choose a format and tone, and select **Generate draft**. Each result opens as a new document.
- In **Refine**, open the draft you want to revise, describe the changes, and review the result before saving it as a new draft. The source document stays available in the library.
- **Model** lists the full Ollama Cloud catalog. Models that advertise no text-generation capability appear disabled. **More options** provides an audience field and connection settings. [Ollama model catalog](https://ollama.com/api/tags) For research or personal writing, supply the facts and sources you want used.
- Use the formatting toolbar for rich text. The **Edit Markdown** button opens the body as Markdown source.
- **Export** downloads Markdown or standalone HTML. For PDF output, select **Print / Save PDF** and choose the browser’s Save as PDF destination. The print layout includes the title and document body.
- Drafts autosave in this browser’s local storage. Export a file to back it up or move it to another device. The app opens with one editable example essay.

## Deploy on Railway

1. Connect this repository to a Railway service and select the branch containing the app. Railway detects the root Dockerfile, builds the client, and starts the Node server. [Railway Dockerfile guide](https://docs.railway.com/builds/dockerfiles)
2. Choose how writers connect to Ollama. Leave `OLLAMA_API_KEY` empty for per-session keys, or set it as a Railway service variable for a shared account. In shared-key mode, anyone with workspace access can consume that account’s quota. Set `WORKSPACE_PASSWORD` to restrict access before exposing a shared key through the service. The sign-in username is `folio`. [Ollama Cloud](https://docs.ollama.com/cloud)
3. Generate a public domain in the service’s networking settings. The app binds to `0.0.0.0` and reads Railway’s `PORT`. Use `/api/health` as the optional health-check path.

| Variable             | Purpose                                                                                                                                                                                                                                                                                      |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OLLAMA_API_KEY`     | Optional shared server-side key. Writers can also supply a personal key in connection settings. Personal keys are held in tab memory, sent to the server over the connection, and cleared on reload.                                                                                         |
| `OLLAMA_MODELS`      | Optional comma-separated preferred model IDs. Available preferences appear first, followed by the remaining cloud models. The server caches the catalog for 10 minutes. During an outage it uses the last successful catalog, or these preferences and the GPT-OSS defaults on a cold start. |
| `WORKSPACE_PASSWORD` | Optional HTTP Basic password for the workspace and writing API. Use the Railway HTTPS domain when signing in.                                                                                                                                                                                |
| `PORT`               | Listening port, default `3000`.                                                                                                                                                                                                                                                              |
| `HOST`               | Bind address, default `0.0.0.0`.                                                                                                                                                                                                                                                             |

## Architecture

- `src/Studio.tsx` and `src/editor.ts` provide the shared Tiptap editor, Markdown conversion, revision review and exports.
- `src/Assistant.tsx` builds a single request from the brief, format, tone, audience and selected model.
- `shared/writing.ts` defines the request contract, validation, format suggestions and prompt construction. Add a suggested format to the list or use **Custom** directly in the app.
- `server/index.ts` serves the built client and handles API requests. `server/ollama.ts` adapts validated requests to Ollama’s chat endpoint and handles incomplete responses and provider errors. [Ollama chat API](https://docs.ollama.com/api/chat)
- `src/documents.ts` handles browser persistence, HTML sanitization and file downloads. On Railway the service is stateless and needs no database or volume.

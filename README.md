# Folio writing studio

Folio is a TypeScript writing workspace for creating documents from a brief or revising a supplied draft. Document format and visual style are free-text fields with suggestions. A CV, research paper, or custom format uses the same editor, model adapter, and print pipeline.

## Deploy on Railway

1. Create a Railway service from the repository and select the branch containing this app.
2. Set the service variable `OLLAMA_API_KEY`. The default model is `glm-5.3:cloud`. Set `OLLAMA_MODEL` to select a different Ollama Cloud model.
3. Deploy from the repository root and generate a service domain. The included Dockerfile installs Chromium, fonts and Poppler. The service listens on Railway's `PORT` and exposes `/health`.

The API key stays on the server. Anyone with access to the deployed editor can generate documents against that key. User documents live in the current browser tab. Download the PDF or copy the HTML/CSS source before leaving.

[Railway Dockerfile deployments](https://docs.railway.com/builds/dockerfiles) · [Ollama Cloud model and direct API example](https://ollama.com/library/glm-5.3:cloud)

## Run locally

Use Node.js 22.19 or newer, npm, and the Poppler command-line utilities. Install Poppler with `brew install poppler` on macOS or `apt-get install poppler-utils` on Debian. On Linux, add `--with-deps` to the Playwright install command below to install Chromium's system libraries.

```sh
npm ci
npx playwright install --only-shell chromium
npm run build
npm start
```

Set `OLLAMA_API_KEY` in the environment or in a local `.env` file using `.env.example` as a reference. Open http://localhost:3000. The specimen and manual source rendering work without a model key.

## Rendering and page limits

The writer sends the brief, style, format, and optional draft to Ollama Cloud. The adapter requests semantic HTML with embedded print CSS. The source editor exposes the sanitized document for manual changes.

Playwright prints the source in headless Chromium. Poppler counts the PDF's pages and rasterizes each accepted page for the preview. Download PDF returns the bytes used to create those images. Rendering changes replaces the preview and download together. The limit is 1–20 A4 pages. An over-length generation gets one condensation attempt. If the result still exceeds the limit, the editor reports the measured count. A failed render preserves the last successful preview.

The application serves HTML with `Cache-Control: no-store`. Vite fingerprints JavaScript and CSS, and the server gives those files a one-year immutable cache lifetime.

## Tests

Run `npm test` after installing the local dependencies above. The suite builds the production frontend and specimen, checks the Ollama request contract with a test transport, and exercises the editor through a real HTTP server and headless browser. PDF tests independently rasterize the downloaded bytes and compare every preview page. The automated tests do not consume Ollama credits.

# Margin writing studio

A TypeScript writing desk with editable HTML and CSS, a live preview, and an Ollama Cloud writing assistant. Requires Node 22.19 or newer. Run `npm ci` to install dependencies.

## Run locally

Set `OLLAMA_API_KEY` in the project-root `.env` file or export it in your shell. Run `npm run dev` or `npm start`, then open http://localhost:3000. Both commands load `.env` at startup. Exported variables take precedence. Restart the app after editing `.env`. The editor also works without a key. Set `OLLAMA_MODEL` to override the default `deepseek-v4.1-flash:1017-cloud`.

## Deploy on Railway

Create a Railway service from this repository, set `OLLAMA_API_KEY` in its variables, and generate a public domain. Set `STUDIO_PASSWORD` before exposing a service backed by your paid account. Sign in with username `writer` and that password. Without a password, anyone with access to the service can use its model proxy. Railway builds the Dockerfile, supplies PORT, and checks /health.

## Writing

Click inside Preview to edit the rendered document, or select HTML or CSS to edit its source. Undo reverses the most recent document change, including assistant edits and history restores. The assistant receives the current UTC time and source. Its activity feed streams Markdown-formatted replies and shows messages, tool calls, arguments and results. It can search and fetch through Ollama, read the live document, and replace unique passages. Conflicting edits return feedback to the agent.

The document and last 80 revision snapshots are stored in this browser. Restore a snapshot from History. Restoring also creates a snapshot. Chat activity lasts for the current page session. Export PDF opens the browser print dialog for the document. Select Save as PDF.

The server sends fresh HTML on every visit and content-addressed JavaScript and CSS with immutable cache headers.

## Tests

Run `npm test`. Tests use a simulated Ollama upstream. Browser integration tests use Chrome or Chromium when installed. Set CHROME_BIN to select the executable.

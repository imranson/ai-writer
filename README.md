# Margin writing studio

A TypeScript writing desk with editable HTML and CSS, a live preview, and an Ollama Cloud writing assistant. Requires Node 22.19 or newer. Run `npm ci` to install dependencies.

## Run locally

Set `OLLAMA_API_KEY` in the project-root `.env` file or export it in your shell. Run `npm run dev` and open http://localhost:3000. Editing app source files restarts the dev server automatically and preserves terminal output. Refresh the browser to pick up updated pages, scripts, and styles. Use `npm start` for a single run without watching files. Both commands load `.env` at startup. Exported variables take precedence. Restart the app after editing `.env`. The editor also works without a key. Set `OLLAMA_MODEL` to override the default `deepseek-v4.1-flash:1017-cloud`.

## Deploy on Railway

Create a Railway service from this repository, set `OLLAMA_API_KEY` in its variables, and generate a public domain. Attach a writable persistent volume (for example at `/app/data`) before deployment. Accounts, sessions, documents and revisions share one SQLite database. The server uses `STUDIO_DATA_DIR`, then `RAILWAY_VOLUME_MOUNT_PATH`, then the local `data/` directory. Run one application instance per volume and back up the database. Serve the production app over HTTPS. Set `STUDIO_PASSWORD` to require an invitation code at registration. Leaving it empty permits open registration. Each user chooses their own username and password. Railway builds the Dockerfile, supplies PORT, and checks /health.

## Writing

Click inside Preview to edit the rendered document, or select HTML or CSS to edit its source. Undo reverses the most recent document change, including assistant edits and history restores. The assistant receives the current UTC time and source. Its activity feed streams Markdown-formatted replies and shows messages, tool calls, arguments and results. It can search and fetch through Ollama, read the live document, and replace unique passages. Conflicting edits return feedback to the agent.

Use New, Rename and the document selector to manage your private library. Edits and the last 80 revision snapshots per document are saved to your account. If another tab changes a document, save a copy to keep both versions. Users with an existing browser draft can select Import browser draft to transfer it and its history to their signed-in account. Restore a snapshot from History. Restoring also creates a snapshot. Chat activity lasts for the current page session. Export PDF opens the browser print dialog for the document. Select Save as PDF.

The server sends fresh HTML on every visit and content-addressed JavaScript and CSS with immutable cache headers.

## Tests

Run `npm test`. Tests use a simulated Ollama upstream. Browser integration tests use Chrome or Chromium when installed. Set CHROME_BIN to select the executable.

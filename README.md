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

## Model and harness evals

Run `npm run eval -- --list` to see the four writing tasks. With `OLLAMA_API_KEY` set, run the same suite for each setup and save its JSON report:

```sh
npm run --silent eval -- --model "$MODEL_A" > baseline.json
npm run --silent eval -- --model "$MODEL_B" > candidate.json
```

Set MODEL_A and MODEL_B to the Ollama model names you want to compare. To compare harnesses, hold the model fixed and add `--harness ./path/to/adapter.mjs` after the npm argument separator. The adapter exports an async `runCase({model, prompt, doc})` function returning `{doc, reply, trace?}`. Both input and output documents have string fields `html` and `css`. Each case starts a fresh conversation and document.

The built-in headless adapter uses Studio’s system prompt, tool schemas, and exact-passage editor. It uses a fixed clock, requests complete replies, and returns tool errors for web requests.

Version 2 grades four independent tasks once per run. Each requires exact preservation of source outside the requested change.

| Case | What must succeed |
| --- | --- |
| Minutes | Edit three occurrences in the draft, preserve the quotation and approved minutes, and report the edit count. |
| Publication queue | Choose each next eligible row by dependency, date, and original order, and leave the previous issue intact. |
| Guide | Rename an HTML ID and its local references across HTML and CSS, preserving similar IDs, external-page fragments, and comments. |
| Print allocation | Reconcile revisions by approval status and revision number, apportion a reserve by largest remainder, apply a transfer, and rank the balances without editing the document. |

The design combines editing instructions as studied in [CoEdIT](https://aclanthology.org/2023.findings-emnlp.350/) and checks requested changes alongside preservation conditions as in [WordEval](https://microsoft.github.io/WordEval/). All four fixtures are original to this suite.

The JSON report includes the suite version, per-case HTML and CSS checks, exact reply checks where requested, outputs, elapsed time, and adapter errors. Any failed check or adapter error produces exit code 1. Compare setups on the same suite version. Earlier unversioned reports used simpler prompts. These four cases measure instruction following and source preservation. Subjective prose quality requires a separate assessment.

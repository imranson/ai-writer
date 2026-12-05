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

## Assistant context

Studio and the built-in eval harness keep a bounded working context. Ollama manages the context window for each model. Each call requests up to 2,048 output tokens for ordinary turns or 6,144 after web research begins. The harness budgets serialized UTF-8 bytes conservatively to leave room for tool definitions and model formatting. The browser sizes its source and history budgets using the reported model capacity. Drafts that fit travel inline. For longer drafts, the model sees field lengths, a heading index and nearby source for literal quotations in the request. It can search or page through live HTML and CSS in 640-code-unit excerpts. Each page supplies a continuation offset. The assistant tracks scanned pages across context compaction, can revisit passages by literal query, and stops a stalled scan after three repeated page requests. Exact-passage edits still run against the full source.

The latest user request and recent complete tool exchanges have priority. Oversized messages carry an archive pointer. The model can search the original session or read a numbered message, and can maintain a short working note for constraints and unfinished work. Studio prepares this view before sending the chat request. The archive and note belong to the open document in the browser tab and expire on reload. Each request can run for up to 10,000 model rounds. Stop interrupts an active request and preserves edits already applied. The chat header shows the last model round’s reported input and output tokens as a percentage of the model capacity reported by Ollama’s `/api/show`. When capacity is unavailable, it displays the token count alone. Hover for exact counts. Research requests carry source URLs and short excerpts forward. After four web rounds without an edit, Studio prompts the assistant to apply supported findings. It can continue verifying citations and making edits until it returns its final reply.

This design applies on-demand retrieval and structured notes to keep working context small. Position-dependent retrieval errors in long prompts motivated testing a decision and a passage buried in the middle of separate inputs. [Anthropic on context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) · [Liu et al., Lost in the Middle](https://aclanthology.org/2024.tacl-1.9/)

## Tests

Run `npm test`. Tests use a simulated Ollama upstream. Browser integration tests use Chrome or Chromium when installed. Set CHROME_BIN to select the executable.

## Model and harness evals

Run `npm run eval -- --list` to see the five writing tasks. With `OLLAMA_API_KEY` set, run the same suite for each setup and save its JSON report:

```sh
npm run --silent eval -- --model "$MODEL_A" > baseline.json
npm run --silent eval -- --model "$MODEL_B" > candidate.json
```

Set MODEL_A and MODEL_B to the Ollama model names you want to compare. To compare harnesses, hold the model fixed and add `--harness ./path/to/adapter.mjs` after the npm argument separator. The adapter exports an async `runCase({model, prompt, doc, history})` function returning `{doc, reply, trace?}`. Both input and output documents have string fields `html` and `css`. Each case has an isolated document and an array of prior messages in chronological order.

The built-in headless adapter uses Studio’s system prompt, tool schemas, and exact-passage editor. It uses a fixed clock, requests complete replies, and returns tool errors for web requests.

Version 3 grades five independent tasks once per run. Each requires exact preservation of source outside the requested change.

| Case | What must succeed |
| --- | --- |
| Minutes | Edit three occurrences in the draft, preserve the quotation and approved minutes, and report the edit count. |
| Publication queue | Choose each next eligible row by dependency, date, and original order, and leave the previous issue intact. |
| Guide | Rename an HTML ID and its local references across HTML and CSS, preserving similar IDs, external-page fragments, and comments. |
| Print allocation | Reconcile revisions by approval status and revision number, apportion a reserve by largest remainder, apply a transfer, and rank the balances without editing the document. |
| Archived decision | Recover an earlier decision from 320 prior messages and apply it to one record in a 1,600-record document. |

The design combines editing instructions as studied in [CoEdIT](https://aclanthology.org/2023.findings-emnlp.350/) and checks requested changes alongside preservation conditions as in [WordEval](https://microsoft.github.io/WordEval/). All five fixtures are original to this suite.

The JSON report includes the suite version, per-case HTML and CSS checks, exact reply checks where requested, outputs, elapsed time, and adapter errors. Any failed check or adapter error produces exit code 1. Compare setups on the same suite version. Earlier unversioned reports used simpler prompts. The cases measure instruction following, retrieval and source preservation. Subjective prose quality requires a separate assessment.

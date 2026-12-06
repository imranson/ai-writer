# Folio

A compact TypeScript writing workspace for Ollama Cloud. Write directly on the page while the assistant streams Markdown, searches the web, fetches sources, or changes the document. Each document has its own conversation and SQLite revision history.

## Run locally

Use Node.js 22.19 or later.

```sh
npm ci
npm run build
export OLLAMA_API_KEY='your Ollama Cloud API key'
npm start
```

Open http://localhost:3000. Editing, autosave, undo, and PDF export also work without a model key. The default model is `deepseek-v4.1-flash:1017-cloud`. Set `OLLAMA_MODEL` to use another tool-capable Ollama Cloud model.

## Deploy on Railway

1. Create a Railway service from this repository. The included Dockerfile builds the frontend and the service listens on Railway's assigned `PORT`.
2. Mount a persistent volume at `/data`. The app uses `RAILWAY_VOLUME_MOUNT_PATH` automatically. Run one service replica for the SQLite database. [Railway volume setup](https://docs.railway.com/volumes)
3. Add `OLLAMA_API_KEY` to service variables. Set `APP_PASSWORD` to restrict the service before generating a public domain. When configured, the browser accepts any username and requires that password. Without it, visitors can use the configured Ollama account.
4. Deploy and generate an HTTPS domain. Railway checks `/health` on startup.

Each browser profile receives a private workspace through a persistent HTTP-only cookie. The shared service password controls entry to the app. Workspace identity comes from the cookie, so clearing it loses access to that workspace. Use `DATA_DIR` to override the local `data/` directory.

## Writing and undo

Select **Documents** to create or switch documents. Edit the title and body directly, and use the formatting toolbar on selected text. Chat with the assistant in the adjacent panel. Enter sends, Shift+Enter adds a line, and the stop button cancels a reply. Tool activity appears in the conversation.

Autosave stores the title, HTML fragment, and CSS together. A save based on an older revision merges independent fields and disjoint text changes. Overlapping edits keep the local draft open for resolution. Undo walks back committed edits, including assistant changes, one revision at a time. **Export PDF** opens the browser print dialog with the document title, content, and styles. Select **Save as PDF** as the destination.

HTML entry pages revalidate on each visit. The build creates content-hashed JavaScript and CSS URLs with one-year immutable caching. Private API responses use `no-store`.

## Agent and evaluations

The production harness gives the model the UTC datetime, document metadata, conversation, and seven tools. It streams the reply and runs tool calls until the model finishes or the user stops it. Web requests go through Ollama's hosted endpoints. [Ollama tool calling](https://docs.ollama.com/capabilities/tool-calling) · [Ollama web search and fetch](https://docs.ollama.com/capabilities/web-search)

| Tool | Operation |
| --- | --- |
| `read_document` | Read up to 4,000 UTF-16 units of one field and return the revision and offsets |
| `find_document` | Locate literal text in title, HTML or CSS and return paged match offsets. Narrow by range or case sensitivity and request short surrounding snippets. |
| `edit_document` | Apply a revision-based insertion, deletion, or replacement at a field offset |
| `calculate` | Evaluate a real-valued numeric expression |
| `web_search` | Search by query |
| `web_fetch` | Retrieve a page by URL |
| `clear_context` | End the turn and start fresh for the next message in this document |

The assistant can clear its own context, or you can select **Clear context** in the chat header. Earlier messages stay visible in the transcript. The next request starts with the current document and a fresh conversation.

**Last context** shows prompt plus generated tokens from the last completed model call, including intermediate tool rounds. The assistant also receives this reading. A dash means no measurement is available. The default model’s percentage uses its published 1M-token window. Set `OLLAMA_CONTEXT_WINDOW` to the effective window in tokens for a custom deployment. For other models without a configured window, the indicator shows the measured count alone. [Ollama chat metrics](https://docs.ollama.com/api/chat) · [Default model capacity](https://ollama.com/library/deepseek-v4.1-flash:1017-cloud)

Run the live evaluation matrix with a configured Ollama key. Each case runs in its own temporary in-memory database. The production `document` harness starts with the title, revision, and field lengths in context. The `read-first` harness asks the model to inspect it with a tool.

```sh
npm run eval
EVAL_MODELS='model-one,model-two' EVAL_HARNESSES='document,read-first' npm run eval
```

The runner checks the UTC date, a targeted prose edit, a CSS change, and research using both web tools. It writes a JSON result per combination and case, including pass/fail, duration, tool activity, and the answer or error. A failed case sets a nonzero exit code. These are behavioral checks, not writing-quality scores.

## Tests

```sh
npm test
npm run test:browser
```

The first command runs the TypeScript check, production build, unit tests, and HTTP integration suite. The second launches headless Google Chrome against a temporary server and exercises the visual editor and chat. Set `CHROME_PATH` for a custom Chromium executable. Both suites use isolated SQLite databases and deterministic provider fixtures. Live cloud calls are confined to the evaluation command when testing.

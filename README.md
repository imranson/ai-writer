# Folio

A compact TypeScript writing workspace for Ollama Cloud. Write directly on the page while the assistant streams Markdown, searches the web, fetches sources, or changes the document. Each document has its own conversation and PostgreSQL revision history.

## Run locally

Use Node.js 22.19 or later and a PostgreSQL database. Give the application database user permission to create tables in the database.

```sh
npm ci
npm run build
export DATABASE_URL='postgresql://folio:password@localhost:5432/folio'
export OLLAMA_API_KEY='your Ollama Cloud API key'
npm start
```

Open http://localhost:3000 and create an account. Sign in with the same username and password on another device to open your documents. Editing, autosave, undo, and PDF export also work without a model key. The default model is `deepseek-v4.1-flash:1017-cloud`. Set `OLLAMA_MODEL` to use another tool-capable Ollama Cloud model.

## Deploy on Railway

1. Create a Railway service from this repository. The included Dockerfile builds the frontend and the service listens on Railway's assigned `PORT`.
2. Add a PostgreSQL service and set the app’s `DATABASE_URL` to the database connection URL. Folio creates its tables on startup.
3. Set `OLLAMA_API_KEY` to enable the assistant. Account registration is open to visitors. To restrict who can register or sign in, set `APP_PASSWORD` as an additional shared HTTP Basic access gate.
4. Deploy with one application replica for the in-process chat guard and generate an HTTPS domain. Railway checks `/health` on startup.

Passwords are salted and hashed with scrypt. Each sign-in issues an independent 30-day session. **Sign out** revokes the current session. Production deployments use secure cookies and require HTTPS.

### Import an existing SQLite workspace

Stop the old app, keep a backup of its data directory (including any WAL files), and set `DATABASE_URL` to the destination database. From the new release, run the following before directing visitors to it.

```sh
node src/import-sqlite.ts /path/to/folio.sqlite
```

The importer transfers documents, revisions, conversations, and context usage in one transaction. It skips document IDs already present on subsequent runs. On the same domain, use the original browser profile to create an account or sign in. Folio attaches documents associated with that browser’s old cookie to the account. A lost legacy cookie prevents automatic recovery.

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

The first command runs the TypeScript check, production build, unit tests, and HTTP integration suite. The second launches headless Google Chrome against a temporary server and exercises the visual editor and chat. Set `CHROME_PATH` for a custom Chromium executable. Both suites use isolated embedded PostgreSQL databases and deterministic provider fixtures. Live cloud calls are confined to the evaluation command when testing.

import { findDocument } from "./find.ts";
import { calculate } from "./math.ts";
import {
  capacityFor,
  usedTokens,
  usageLabel,
  resetNotice,
  type ContextUsage,
} from "./context.ts";
import { lines } from "./stream.ts";
import type { Store } from "./store.ts";
import type { Document } from "./document.ts";
export const defaultModel = "deepseek-v4.1-flash:1017-cloud";
export type Harness = "document" | "read-first";
type Args = Record<string, unknown>;
type Call = { function: { name: string; arguments: Args } };
type Message = {
  role: string;
  content: string;
  thinking?: string;
  tool_calls?: Call[];
  tool_name?: string;
};
export type Event =
  | { type: "text" | "activity" | "error"; text: string }
  | { type: "document"; doc: Document }
  | { type: "usage"; usage: ContextUsage }
  | { type: "done" };
function tool(
  name: string,
  description: string,
  fields: Record<string, string>,
  required = Object.keys(fields),
) {
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: {
        type: "object",
        properties: Object.fromEntries(
          Object.entries(fields).map(([k, type]) => [k, { type }]),
        ),
        required,
      },
    },
  };
}
export const tools = [
  tool("read_document", "Read a slice of title, html or css. Offsets are zero-based UTF-16 units, end exclusive. Defaults to the next 4000 units from start (default 0). Use returned end to continue.", { field: "string", start: "integer", end: "integer" }, ["field"]),
  tool(
    "find_document",
    "Locate non-overlapping literal matches in raw title, html or css. Returns revision and zero-based UTF-16 start/end offsets (end exclusive) for read_document or edit_document. Optional start/end restrict the search range. caseSensitive defaults to true. limit is 1–20 (default 8). context adds up to 40 units on each side (default 0). Continue with start=nextStart until null.",
    { field: "string", query: "string", caseSensitive: "boolean", start: "integer", end: "integer", limit: "integer", context: "integer" },
    ["field", "query"],
  ),
  tool("edit_document", "Apply one diff to title, html or css at the given revision. At start (zero-based UTF-16 offset), replace the exact removed text with added text. Use empty removed for insertion or empty added for deletion.", { revision: "integer", field: "string", start: "integer", removed: "string", added: "string" }),
  tool("calculate", "Evaluate a numeric math expression with + - * / % ^, parentheses, pi, e and math functions such as sqrt, log, sin (radians), max or pow.", { expression: "string" }),
  tool("web_search", "Search the web with Ollama.", { query: "string" }),
  tool("web_fetch", "Fetch a web page with Ollama.", { url: "string" }),
  tool(
    "clear_context",
    "Start fresh for the next user message. Ends this turn and clears prior messages and tool results from model context. Keeps the document.",
    {},
  ),
];
export async function runAgent(opts: {
  store: Store;
  owner: string;
  id: string;
  prompt: string;
  emit: (e: Event) => void;
  model?: string;
  capacity?: number;
  harness?: Harness;
  apiKey: string;
  request?: typeof fetch;
  now?: Date;
  signal?: AbortSignal;
}) {
  const { store, owner, id, emit, apiKey, signal } = opts;
  if (!apiKey)
    throw new Error(
      "Set OLLAMA_API_KEY on the server to enable the assistant.",
    );
  const doc = await store.get(owner, id);
  const messages: Message[] = [
    {
      role: "system",
      content:
        "You are a writing assistant. Current UTC datetime: " +
        (opts.now ?? new Date()).toISOString() +
        (opts.harness === "read-first"
          ? " Use read_document to inspect the document."
          : "\nCurrent document: " + JSON.stringify({ title: doc.title, revision: doc.revision, htmlLength: doc.html.length, cssLength: doc.css.length }) + ". Use find_document to locate passages and read_document for content."),
    },
    ...await store.activeHistory(id),
    { role: "user", content: opts.prompt },
  ];
  const system = messages[0].content,
    model = opts.model ?? defaultModel;
  const capacity = capacityFor(model, opts.capacity);
  await store.record(id, "user", opts.prompt);
  async function post(endpoint: string, body: unknown) {
    const response = await (opts.request ?? fetch)(
      "https://ollama.com/api/" + endpoint,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal,
      },
    );
    if (!response.ok)
      throw new Error(
        "Ollama " +
          endpoint +
          " returned " +
          response.status +
          ": " +
          (await response.text()).slice(0, 400),
      );
    return response;
  }
  let answer = "";
  async function activity(text: string) {
    emit({ type: "activity", text });
    await store.record(id, "activity", text);
  }
  try {
    rounds: while (true) {
      messages[0].content =
        system + "\n" + usageLabel({ used: await store.usage(id, model), capacity });
      signal?.throwIfAborted();
      const response = await post("chat", {
        model,
        stream: true,
        messages,
        tools,
      });
      const assistant: Message = { role: "assistant", content: "" },
        calls: Call[] = [];
      let complete = false;
      let used: number | null = null;
      for await (const part of lines<{
        message?: Message;
        done?: boolean;
        error?: string;
        prompt_eval_count?: number;
        eval_count?: number;
      }>(response.body!)) {
        if (part.error) throw new Error(part.error);
        complete ||= !!part.done;
        if (part.done)
          used = usedTokens(part.prompt_eval_count, part.eval_count);
        const m = part.message;
        if (m?.content) {
          assistant.content += m.content;
          answer += m.content;
          emit({ type: "text", text: m.content });
        }
        if (m?.thinking)
          assistant.thinking = (assistant.thinking ?? "") + m.thinking;
        if (m?.tool_calls) calls.push(...m.tool_calls);
      }
      if (!complete) throw new Error("Ollama stream ended early");
      await store.setUsage(id, model, used);
      emit({ type: "usage", usage: { used, capacity } });
      if (!calls.length) break;
      assistant.tool_calls = calls;
      messages.push(assistant);
      for (const {
        function: { name, arguments: a },
      } of calls) {
        signal?.throwIfAborted();
        if (name === "clear_context") {
          if (answer) {
            await store.record(id, "assistant", answer);
            answer = "";
          }
          await store.clearContext(id);
          emit({ type: "activity", text: resetNotice });
          emit({ type: "usage", usage: { used: null, capacity } });
          break rounds;
        }
        await activity(
          ({
            calculate: "Calculating",
            read_document: "Reading document",
            find_document: "Searching document",
            edit_document: "Editing document",
            web_search: "Searching the web",
            web_fetch: "Fetching page",
          }[name] ?? name) +
            (name !== "find_document" && (a.query || a.url) ? " · " + String(a.query ?? a.url) : ""),
        );
        let result: unknown;
        try {
          const field = a.field;
          if ((name === "read_document" || name === "find_document" || name === "edit_document") &&
              field !== "title" && field !== "html" && field !== "css")
            throw Error("Choose field title, html or css");
          if (name === "calculate") result = calculate(a.expression);
          else if (name === "find_document")
            result = findDocument(await store.get(owner, id), field as "title" | "html" | "css", a);
          else if (name === "read_document") {
            const current = await store.get(owner, id);
            const text = current[field as "title" | "html" | "css"];
            const start = a.start === undefined ? 0 : a.start;
            if (typeof start !== "number" || !Number.isSafeInteger(start) || start < 0 || start > text.length)
              throw Error("Invalid start offset");
            const limit = a.end === undefined ? start + 4000 : a.end;
            if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < start || limit > start + 4000)
              throw Error("Use an end offset within 4000 units of start");
            const end = Math.min(text.length, limit);
            result = { revision: current.revision, field, start, end, length: text.length, text: text.slice(start, end) };
          } else if (name === "edit_document") {
            const { revision: rev, start, removed, added } = a;
            if (typeof rev !== "number" || !Number.isSafeInteger(rev))
              throw Error("Pass the revision from read_document or find_document");
            const base = await store.version(id, rev);
            const key = field as "title" | "html" | "css";
            const text = base[key];
            if (typeof start !== "number" || !Number.isSafeInteger(start) || start < 0 || start > text.length ||
                typeof removed !== "string" || typeof added !== "string" || !text.startsWith(removed, start))
              throw Error("Diff does not match this revision. Read the range and retry.");
            const next = { ...base, [key]: text.slice(0, start) + added + text.slice(start + removed.length) };
            const updated = await store.save(owner, id, rev, next);
            emit({ type: "document", doc: updated });
            result = { revision: updated.revision };
          } else if (name === "web_search" || name === "web_fetch") {
            const field = name === "web_search" ? "query" : "url";
            if (typeof a[field] !== "string") throw Error("Missing " + field);
            result = await (await post(name, { [field]: a[field] })).json();
          } else throw Error("Unknown tool");
        } catch (e) {
          signal?.throwIfAborted();
          result = { error: (e as Error).message };
          await activity((e as Error).message);
        }
        messages.push({
          role: "tool",
          tool_name: name,
          content: JSON.stringify(result),
        });
      }
    }
  } finally {
    if (answer) await store.record(id, "assistant", answer);
  }
  emit({ type: "done" });
}

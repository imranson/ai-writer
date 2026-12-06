import { runAgent, type Harness, type Event } from "../src/agent.ts";
import { testStore } from "../tests/support/store.ts";
export const cases = [
  {
    name: "dated reply",
    prompt: "What is today’s UTC date? Reply with the ISO date only.",
  },
  {
    name: "targeted edit",
    prompt:
      "Change only the word violet to indigo in the document. Leave the title and formatting intact.",
  },
  {
    name: "style",
    prompt:
      "Make the document paragraphs italic with CSS. Keep the prose unchanged.",
  },
  {
    name: "web research",
    prompt:
      "Use web search to find the official Ollama web search documentation, fetch that page, then name both REST endpoints.",
  },
];
export async function evaluate(
  model: string,
  harness: Harness,
  test: (typeof cases)[number],
  apiKey: string,
  request?: typeof fetch,
) {
  const store = await testStore(),
    owner = "eval",
    doc = await store.create(owner);
  const initial = await store.save(owner, doc.id, 0, {
    title: "Field notes",
    html: "<p>The violet feather.</p>",
    css: "",
  });
  const events: Event[] = [],
    now = new Date();
  const started = Date.now();
  try {
    await runAgent({
      store,
      owner,
      id: doc.id,
      model,
      harness,
      prompt: test.prompt,
      apiKey,
      request,
      now,
      signal: AbortSignal.timeout(120000),
      emit: (e) => events.push(e),
    });
    const result = await store.get(owner, doc.id),
      answer = events
        .flatMap((e) => (e.type === "text" ? [e.text] : []))
        .join("");
    const activity = events.flatMap((e) =>
      e.type === "activity" ? [e.text] : [],
    );
    const checks: Record<string, boolean> = {
      "dated reply": answer.trim() === now.toISOString().slice(0, 10),
      "targeted edit":
        result.html === "<p>The indigo feather.</p>" &&
        result.css === "" &&
        result.title === initial.title,
      style:
        /font-style\s*:\s*italic/i.test(result.css) &&
        result.html === initial.html,
      "web research":
        activity.some((s) => s.startsWith("Searching the web")) &&
        activity.some((s) => s.startsWith("Fetching page")) &&
        answer.includes("/api/web_search") &&
        answer.includes("/api/web_fetch"),
    };
    return {
      model,
      harness,
      case: test.name,
      pass: checks[test.name],
      ms: Date.now() - started,
      activity,
      answer,
    };
  } catch (e) {
    return {
      model,
      harness,
      case: test.name,
      pass: false,
      error: (e as Error).message,
      ms: Date.now() - started,
    };
  } finally {
    await store.db.close();
  }
}

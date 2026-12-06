import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../src/store.ts";
import { runAgent, type Event } from "../src/agent.ts";
test("agent can recover from a stale tool edit and preserves concurrent user work", async () => {
  const store = new Store(),
    doc = store.create("u"),
    events: Event[] = [];
  const newer = store.save("u", doc.id, 0, { ...doc, title: "User title" });
  let turn = 0;
  const call = (name: string, args: object) => ({
    message: { tool_calls: [{ function: { name, arguments: args } }] },
    done: true,
  });
  await runAgent({
    store,
    owner: "u",
    id: doc.id,
    prompt: "Edit the body",
    apiKey: "mock",
    emit: (e) => events.push(e),
    request: async (_url, o) => {
      const { messages } = JSON.parse(String(o?.body));
      turn++;
      if (turn === 1)
        return Response.json(
          call("edit_document", { revision: 0, title: "Old idea" }),
        );
      if (turn === 2) {
        assert.match(messages.at(-1).content, /overlap/);
        return Response.json(call("read_document", {}));
      }
      if (turn === 3) {
        assert.equal(JSON.parse(messages.at(-1).content).title, newer.title);
        return Response.json(
          call("edit_document", {
            revision: newer.revision,
            html: "<p>New idea</p>",
          }),
        );
      }
      return Response.json({ message: { content: "Done" }, done: true });
    },
  });
  assert.equal(store.get("u", doc.id).title, newer.title);
  assert.equal(store.get("u", doc.id).html, "<p>New idea</p>");
  assert.equal(events.at(-1)?.type, "done");
  store.db.close();
});
test("interrupted provider stream surfaces failure, retains partial answer, and emits no completion", async () => {
  const store = new Store(),
    doc = store.create("u"),
    events: Event[] = [];
  await assert.rejects(
    runAgent({
      store,
      owner: "u",
      id: doc.id,
      prompt: "Write",
      apiKey: "mock",
      emit: (e) => events.push(e),
      request: async () => Response.json({ message: { content: "Beginning" } }),
    }),
    /ended early/,
  );
  assert.deepEqual(
    store.history(doc.id).at(-1),
    Object.assign(Object.create(null), {
      role: "assistant",
      content: "Beginning",
    }),
  );
  assert.ok(events.every((e) => e.type !== "done"));
  store.db.close();
});

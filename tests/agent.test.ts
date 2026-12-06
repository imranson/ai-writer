import { test } from "node:test";
import assert from "node:assert/strict";
import { testStore } from "./support/store.ts";
import { runAgent, type Event } from "../src/agent.ts";
test("agent can recover from a stale tool edit and preserves concurrent user work", async () => {
  const store = await testStore(),
    doc = await store.create("u"),
    events: Event[] = [];
  const newer = await store.save("u", doc.id, 0, { ...doc, title: "User title" });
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
          call("edit_document", { revision: 0, field: "title", start: 0, removed: doc.title, added: "Old idea" }),
        );
      if (turn === 2) {
        assert.match(messages.at(-1).content, /overlap/);
        return Response.json(call("read_document", { field: "title" }));
      }
      if (turn === 3) {
        assert.equal(JSON.parse(messages.at(-1).content).text, newer.title);
        return Response.json(
          call("edit_document", {
            revision: newer.revision,
            field: "html", start: 0, removed: "", added: "<p>New idea</p>",
          }),
        );
      }
      return Response.json({ message: { content: "Done" }, done: true });
    },
  });
  assert.equal((await store.get("u", doc.id)).title, newer.title);
  assert.equal((await store.get("u", doc.id)).html, "<p>New idea</p>");
  assert.equal(events.at(-1)?.type, "done");
  await store.db.close();
});
test("interrupted provider stream surfaces failure, retains partial answer, and emits no completion", async () => {
  const store = await testStore(),
    doc = await store.create("u"),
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
    (await store.history(doc.id)).at(-1),
    {
      role: "assistant",
      content: "Beginning",
    },
  );
  assert.ok(events.every((e) => e.type !== "done"));
  await store.db.close();
});

test("paged reads, exact diffs and calculations flow through the tool loop", async () => {
  const store = await testStore();
  const doc = await store.create("u");
  const html = "a".repeat(4050) + "violet.";
  const initial = await store.save("u", doc.id, 0, { ...doc, html });
  const calls = [
    ["read_document", { field: "html" }],
    ["read_document", { field: "html", start: 4050, end: 4056 }],
    ["edit_document", { revision: initial.revision, field: "html", start: 4050, removed: "orange", added: "red" }],
    ["edit_document", { revision: initial.revision, field: "html", start: 4050, removed: "violet", added: "indigo" }],
    ["calculate", { expression: "-2^2 + sqrt(81) * 2^3^2" }],
    ["read_document", { field: "html", start: 0, end: 4001 }],
    ["read_document", { field: "html", start: html.length }],
    ["edit_document", { revision: initial.revision + 1, field: "html", start: 4050, removed: "", added: "✨" }],
    ["edit_document", { revision: initial.revision + 2, field: "html", start: 4051, removed: "indigo", added: "" }],
  ] as const;
  const results: ReturnType<typeof JSON.parse>[] = [];
  let round = 0;
  try {
    await runAgent({
      store, owner: "u", id: doc.id, apiKey: "mock", prompt: "Edit and calculate", emit() {},
      request: async (_url, init) => {
        const { messages } = JSON.parse(String(init?.body));
        assert.ok(!messages[0].content.includes(html));
        if (round) results.push(JSON.parse(messages.at(-1).content));
        const call = calls[round++];
        return Response.json({ done: true, message: call
          ? { tool_calls: [{ function: { name: call[0], arguments: call[1] } }] }
          : { content: "Done" } });
      },
    });
    assert.equal(results[0].text.length, 4000);
    assert.equal(results[1].text, "violet");
    assert.match(results[2].error, /does not match/);
    assert.equal(results[3].revision, initial.revision + 1);
    assert.equal(results[4], 4604);
    assert.match(results[5].error, /4000/);
    assert.deepEqual(results[6], {
      revision: initial.revision + 1, field: "html", start: html.length,
      end: html.length, length: html.length, text: "",
    });
    assert.equal(results[7].revision, initial.revision + 2);
    assert.equal(results[8].revision, initial.revision + 3);
    assert.equal((await store.get("u", doc.id)).html, "a".repeat(4050) + "✨.");
  } finally {
    await store.db.close();
  }
});

test("find pages through a long field and supplies exact read and edit positions", async () => {
  const store = await testStore();
  const doc = await store.create("u");
  const prefix = "🌱".repeat(3000);
  const html = prefix + "[Draft] [DRAFT] [Draft]";
  const initial = await store.save("u", doc.id, 0, { ...doc, html });
  const search = { field: "html", query: "[draft]", caseSensitive: false, limit: 1 };
  let round = 0;
  let position = 0;
  let revision = 0;
  const call = (name: string, args: object) => Response.json({
    done: true, message: { tool_calls: [{ function: { name, arguments: args } }] },
  });
  try {
    await runAgent({
      store, owner: "u", id: doc.id, apiKey: "mock", prompt: "Publish the second draft", emit() {},
      request: async (_url, init) => {
        const { messages } = JSON.parse(String(init?.body));
        if (round++ === 0) return call("find_document", search);
        const result = JSON.parse(messages.at(-1).content);
        if (round === 2) {
          assert.deepEqual(result.matches, [{ start: prefix.length, end: prefix.length + 7 }]);
          assert.equal(result.nextStart, prefix.length + 8);
          return call("find_document", { ...search, start: result.nextStart, end: result.nextStart + 8, context: 2 });
        }
        if (round === 3) {
          assert.equal(result.revision, initial.revision);
          assert.equal(result.nextStart, null);
          const [hit] = result.matches;
          assert.equal(hit.before, "");
          assert.equal(hit.after, " ");
          position = hit.start;
          revision = result.revision;
          return call("read_document", { field: result.field, start: position, end: hit.end });
        }
        if (round === 4) {
          assert.equal(result.text, "[DRAFT]");
          return call("edit_document", { field: "html", revision, start: position, removed: result.text, added: "[Live]" });
        }
        if (round === 5) return call("find_document", { field: "html", query: "[draft]" });
        assert.equal(result.revision, initial.revision + 1);
        assert.deepEqual(result.matches, []);
        assert.equal(result.nextStart, null);
        return Response.json({ done: true, message: { content: "Done" } });
      },
    });
    assert.equal((await store.get("u", doc.id)).html, prefix + "[Draft] [Live] [Draft]");
  } finally {
    await store.db.close();
  }
});

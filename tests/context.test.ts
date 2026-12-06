import { test } from "node:test";
import assert from "node:assert/strict";
import { runAgent, defaultModel, type Event } from "../src/agent.ts";
import { capacityFor, usedTokens, usageLabel } from "../src/context.ts";
import { testStore } from "./support/store.ts";

test("usage distinguishes unknown counts and capacity from measured zero", () => {
  assert.equal(usedTokens(0, 0), 0);
  assert.equal(usedTokens(100, 4), 104);
  assert.equal(usedTokens(100), null);
  assert.equal(usedTokens(-1, 4), null);
  assert.equal(capacityFor("other"), null);
  assert.equal(capacityFor(defaultModel), 1_000_000);
  assert.equal(capacityFor("other", 4096), 4096);
  assert.equal(
    usageLabel({ used: 512, capacity: 4096 }),
    "Last context: 512 / 4,096 tokens (12.5%)",
  );
  assert.equal(
    usageLabel({ used: 512, capacity: null }),
    "Last context: 512 tokens",
  );
});
test("assistant reset ends the turn, preserves transcript and excludes all earlier chat from the next prompt", async (t) => {
  const store = await testStore();
  t.after(() => store.db.close());
  const owner = "a",
    { id } = await store.create(owner),
    other = await store.create(owner);
  await store.record(id, "user", "previous topic");
  await store.record(other.id, "user", "separate conversation");
  const events: Event[] = [];
  await runAgent({
    store,
    id,
    owner,
    apiKey: "fixture",
    prompt: "start over",
    emit: (e) => events.push(e),
    request: async () =>
      Response.json({
        message: {
          content: "Starting fresh.",
          tool_calls: [{ function: { name: "clear_context", arguments: {} } }],
        },
        done: true,
        prompt_eval_count: 1024,
        eval_count: 8,
      }),
  });
  assert.deepEqual(
    events.filter((e) => e.type === "usage").map((e) => e.usage.used),
    [1032, null],
  );
  assert.equal(events.at(-1)?.type, "done");
  assert.equal((await store.activeHistory(id)).length, 0);
  assert.equal((await store.history(id)).at(-2)?.content, "Starting fresh.");
  assert.equal((await store.activeHistory(other.id)).length, 1);
  await runAgent({
    store,
    id,
    owner,
    apiKey: "fixture",
    prompt: "new topic",
    emit: () => {},
    request: async (_url, init) => {
      const messages = JSON.parse(String(init!.body)).messages;
      assert.deepEqual(
        messages.map((m: { role: string }) => m.role),
        ["system", "user"],
      );
      assert.match(messages[0].content, /Current document:/);
      assert.equal(messages[1].content, "new topic");
      return Response.json({
        message: { content: "OK" },
        done: true,
        prompt_eval_count: 80,
        eval_count: 1,
      });
    },
  });
  assert.equal(await store.usage(id, defaultModel), 81);
});

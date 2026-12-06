import { test } from "node:test";
import assert from "node:assert/strict";
import { merge, blank, clean } from "../src/document.ts";
import { testStore } from "./support/store.ts";
import { lines } from "../src/stream.ts";
import { evaluate, cases } from "../eval/suite.ts";
test("merges independent replacements and preserves either unchanged side", () => {
  assert.equal(merge("abcde", "abXde", "abcde!"), "abXde!");
  assert.equal(merge("a", "a", "b"), "b");
  assert.equal(merge("a", "b", "a"), "b");
  assert.throws(() => merge("abc", "aXc", "aYc"), /overlap/);
});
test("document cleaning preserves visual structure and CSS and strips executable markup", () => {
  const d = clean({
    ...blank,
    html: '<table><tr><td class="x">a</td></tr></table><script>bad()</script><a onclick="bad()" href="javascript:bad()">go</a>',
    css: "td{color:green}",
  });
  assert.match(d.html, /<td class="x">a<\/td>/);
  assert.doesNotMatch(d.html, /script|onclick/);
  assert.equal(d.css, "td{color:green}");
});
test("version history is scoped, transactional and can unwind multiple edits", async () => {
  const s = await testStore(),
    d = await s.create("one");
  await s.create("one");
  await s.create("two");
  assert.equal((await s.list("one")).length, 2);
  await assert.rejects(s.get("two", d.id), /not found/);
  const a = await s.save("one", d.id, 0, { ...d, title: "A" });
  const b = await s.save("one", d.id, 0, { ...d, html: "<p>B</p>" });
  assert.equal(b.title, "A");
  await assert.rejects(s.save("one", d.id, 0, { ...d, title: "X" }), /overlap/);
  await assert.rejects(s.undo("one", d.id, a.revision), /changed/);
  const u = await s.undo("one", d.id, b.revision);
  assert.equal(u.html, "");
  assert.equal(u.title, "A");
  const last = await s.undo("one", d.id, u.revision);
  assert.equal(last.canUndo, false);
  assert.equal(last.title, d.title);
  await s.db.close();
});
test("NDJSON handles split Unicode, empty lines and an unterminated final line", async () => {
  const bytes = new TextEncoder().encode('{"v":"✨"}\n\n{"v":"ok"}');
  const stream = new ReadableStream({
    start(c) {
      for (const b of bytes) c.enqueue(Uint8Array.of(b));
      c.close();
    },
  });
  assert.deepEqual(await Array.fromAsync(lines(stream)), [
    { v: "✨" },
    { v: "ok" },
  ]);
});
test("matrix evaluates each harness against actual model outputs", async () => {
  for (const h of ["document", "read-first"] as const) {
    const r = await evaluate("test", h, cases[0], "mock", async (_url, opt) => {
      const body = JSON.parse(String(opt!.body));
      assert.equal(body.model, "test");
      assert.equal(
        body.messages[0].content.includes("Current document:"),
        h === "document",
      );
      const date = body.messages[0].content.match(/\d{4}-\d\d-\d\d/)[0];
      return new Response(
        JSON.stringify({ message: { content: date }, done: true }),
      );
    });
    assert.equal(r.pass, true);
  }
  const failed = await evaluate(
    "test",
    "document",
    cases[0],
    "mock",
    async () => new Response("down", { status: 503 }),
  );
  assert.equal(failed.pass, false);
});
import { renderMessage, wordCount } from "../web/presentation.ts";
test("chat renders streamed Markdown prefixes and escapes raw HTML", () => {
  assert.match(renderMessage("**half"), /half/);
  assert.match(renderMessage("**half done**"), /<strong>half done<\/strong>/);
  assert.doesNotMatch(renderMessage("<script>alert(1)</script>"), /<script>/);
  assert.equal(wordCount("  two\nwords  "), 2);
  assert.equal(wordCount(" "), 0);
});
import { assetRoute } from "../src/assets.ts";
test("only fingerprinted public bundles receive immutable cache headers", () => {
  for (const path of ["/", "/index.html"])
    assert.equal(assetRoute(path)?.cache, "no-cache");
  for (const extension of ["js", "css"])
    assert.match(
      assetRoute("/assets/index-97qsdFUB." + extension)!.cache,
      /immutable/,
    );
  for (const path of [
    "/assets/index.js",
    "/assets/../index.html",
    "/data/folio.sqlite",
  ])
    assert.equal(assetRoute(path), undefined);
});

test("duplicate saves and undo on an empty history do not create revisions", async () => {
  const store = await testStore();
  try {
    const original = await store.create("u");
    assert.deepEqual(await store.undo("u", original.id, 0), original);
    const edit = { ...original, html: "<p>Saved once</p>" };
    const committed = await store.save("u", original.id, 0, edit);
    assert.deepEqual(await store.save("u", original.id, 0, edit), committed);
    const restored = await store.undo("u", original.id, committed.revision);
    assert.equal(restored.html, original.html);
    assert.equal(restored.canUndo, false);
  } finally {
    await store.db.close();
  }
});

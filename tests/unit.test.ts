import test from "node:test";
import assert from "node:assert/strict";
import {
  readBrief,
  messages,
  pageLimit,
  documentSource,
  generate,
  defaultModel,
} from "../server/writing.js";

import { cachePolicy } from "../server/app.js";
import { printedPages } from "../server/render.js";

test("immutable cache policy is limited to fingerprinted scripts and styles", () => {
  for (const name of [undefined, "/index.html", "main.js", "theme.css"])
    assert.equal(cachePolicy(name), "no-store");
  for (const name of ["index-DP90qFhB.js", "style-12Df_0aH.css"])
    assert.match(cachePolicy(name), /immutable/);
});
test("rendering validates actual PDF metadata before publishing a preview or export", () => {
  assert.equal(printedPages("Pages:   10\nPage size: A4", 10), 10);
  assert.throws(() => printedPages("Pages:   3", 2), /fills 3 pages/);
  for (const invalid of ["Pages: 0", "Pages: 3.5", ""])
    assert.throws(() => printedPages(invalid, 5));
});

const brief = {
  mode: "create",
  format: "Oral history",
  instructions: "Introduce the archive.",
  style: "Two columns in green ink",
  maxPages: 3,
};
test("open-ended formats, style and page budget reach the same writing prompt", () => {
  const parsed = readBrief({ ...brief, draft: "stale draft" });
  assert.equal(parsed.draft, "");
  assert.deepEqual(JSON.parse(messages(parsed)[1].content), {
    ...brief,
    draft: "",
  });
});
test("refinement requires and preserves a draft", () => {
  assert.throws(() => readBrief({ ...brief, mode: "refine" }));
  const parsed = readBrief({
    ...brief,
    mode: "refine",
    draft: "An existing introduction.",
  });
  assert.equal(JSON.parse(messages(parsed)[1].content).draft, parsed.draft);
});
test("validates required inputs, writing mode and integer page limits", () => {
  for (const n of [0, 21, -1, 1.5, "2", NaN]) assert.throws(() => pageLimit(n));
  for (const n of [1, 20]) assert.equal(pageLimit(n), n);
  for (const change of [
    { mode: "invalid" },
    { format: "" },
    { style: " " },
    { instructions: "" },
  ])
    assert.throws(() => readBrief({ ...brief, ...change }));
});
test("HTML and CSS survive repeated source edits while active content is stripped", () => {
  const source = documentSource(
    '<style>h1{color:red}</style><h1 onclick="bad()">Book</h1><script>alert(1)</script>',
  );
  assert.match(source, /h1\{color:red\}/);
  assert.match(source, /<h1>Book<\/h1>/);
  assert.doesNotMatch(source, /onclick|alert\(1\)/);
  assert.equal(documentSource(source), source);
  assert.throws(() => documentSource("<style>p{color:red}</style>"));
});
test("Cloud adapter authenticates server-side, maps the default model and reads HTML", async (t) => {
  const old = { ...process.env };
  t.after(() => {
    for (const k of ["OLLAMA_API_KEY", "OLLAMA_MODEL"]) {
      if (old[k] === undefined) delete process.env[k];
      else process.env[k] = old[k];
    }
  });
  delete process.env.OLLAMA_MODEL;
  delete process.env.OLLAMA_API_KEY;
  const parsed = readBrief(brief);
  await assert.rejects(generate(parsed), /OLLAMA_API_KEY/);
  process.env.OLLAMA_API_KEY = "unit-test";
  assert.equal(defaultModel, "glm-5.3:cloud");
  const value = await generate(parsed, undefined, async (url, options) => {
    assert.equal(url, "https://ollama.com/api/chat");
    assert.equal(
      new Headers(options?.headers).get("Authorization"),
      "Bearer unit-test",
    );
    assert.equal(JSON.parse(String(options?.body)).model, "glm-5.3");
    return Response.json({ message: { content: "<p>Hello</p>" } });
  });
  assert.equal(value, "<p>Hello</p>");
  await assert.rejects(
    generate(
      parsed,
      undefined,
      async () => new Response(null, { status: 429 }),
    ),
    /429/,
  );
});

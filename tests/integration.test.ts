import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app } from "../src/server.ts";
import { testStore } from "./support/store.ts";
import { defaultModel } from "../src/agent.ts";
async function register(origin: string, username = "writer", headers = {}) {
  const response = await fetch(origin + "/api/register", {
    method: "POST", headers, body: JSON.stringify({username, password: "a long test password"}),
  });
  assert.equal(response.status, 201);
  return response.headers.get("set-cookie")!;
}
test("HTTP workspace, caching, tenancy, streaming, tools, concurrent editing, persistence and undo", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "folio-")),
    file = join(dir, "test.sqlite"),
    store = await testStore(file);
  let round = 0;
  const seen: string[] = [];
  const server = app(store, {
    apiKey: "fixture",
    request: async (url, opt) => {
      const name = String(url).split("/").pop()!;
      seen.push(name);
      assert.equal(
        (opt!.headers as Record<string, string>).Authorization,
        "Bearer fixture",
      );
      const b = JSON.parse(String(opt!.body));
      if (name !== "chat") {
        assert.ok(b.query || b.url);
        return Response.json({ summary: "source material" });
      }
      assert.equal(b.model, defaultModel);
      assert.match(b.messages[0].content, /Current UTC datetime: \d{4}/);
      assert.deepEqual(
        b.tools.map((t: { function: { name: string } }) => t.function.name),
        [
          "read_document",
          "find_document",
          "edit_document",
          "calculate",
          "web_search",
          "web_fetch",
          "clear_context",
        ],
      );
      const call = (name: string, args: object) => ({
        function: { name, arguments: args },
      });
      round++;
      if (round === 1) {
        await api(path, "PUT", { ...d, title: "Human title" });
        return chunk({
          tool_calls: [
            call("read_document", { field: "title" }),
            call("web_search", { query: "topic" }),
            call("web_fetch", { url: "https://example.com" }),
          ],
        });
      }
      if (round === 2) {
        assert.ok(
          b.messages.some(
            (m: { tool_name?: string; content: string }) =>
              m.tool_name === "web_fetch" &&
              m.content.includes("source material"),
          ),
        );
        return chunk({
          tool_calls: [
            call("edit_document", {
              revision: 0,
              field: "html", start: 0, removed: "", added: "<p>Assistant text</p>",
            }),
          ],
        });
      }
      return new Response(
        '{"message":{"content":"**All"}}\n{"message":{"content":" done**"},"done":true}\n',
      );
    },
  });
  function chunk(message: object) {
    return new Response(JSON.stringify({ message, done: true }) + "\n");
  }
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    rmSync(dir, { recursive: true, force: true });
  });
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const html = await fetch(origin);
  assert.equal(html.headers.get("cache-control"), "no-cache");
  for (const [, asset] of (await html.text()).matchAll(
    /(?:href|src)="(\/assets\/[^"]+)"/g,
  )) {
    const res = await fetch(origin + asset);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control")!, /immutable/);
  }
  const cookie = (await register(origin)).split(";")[0];
  const w = await fetch(origin + "/api/workspace", {headers: {cookie}});
  function api(path: string, method = "GET", data?: unknown) {
    return fetch(origin + path, {
      method,
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  }
  const path = "/api/docs/" + (await w.json()).docs[0].id,
    d = (await (await api(path)).json()).doc;
  assert.equal((await api("/api/docs", "POST")).status, 201);
  const other = await register(origin, "other");
  assert.equal(
    (
      await fetch(origin + path, {
        headers: { cookie: other.split(";")[0] },
      })
    ).status,
    404,
  );
  const stream = await api(path + "/chat", "POST", {
    prompt: "Research and edit",
  });
  const events = (await stream.text())
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  assert.equal(events.at(-1).type, "done");
  assert.equal(
    events
      .filter((e) => e.type === "text")
      .map((e) => e.text)
      .join(""),
    "**All done**",
  );
  assert.equal(events.filter((e) => e.type === "activity").length, 4);
  assert.deepEqual(seen, ["chat", "web_search", "web_fetch", "chat", "chat"]);
  const result = await (await api(path)).json();
  assert.equal(result.doc.title, "Human title");
  assert.match(result.doc.html, /Assistant text/);
  assert.equal(result.history.at(-1).content, "**All done**");
  const undone = await (
    await api(path + "/undo", "POST", { revision: result.doc.revision })
  ).json();
  assert.equal(undone.title, "Human title");
  assert.equal(undone.html, "");
  assert.equal(undone.css, "");
  await store.db.close();
  const reopened = await testStore(file);
  assert.equal((await reopened.db.query("SELECT count(*)::integer AS n FROM docs")).rows[0].n, 3);
  await reopened.db.close();
});
test("service password gates API and assets, health stays available and cross-site writes fail", async (t) => {
  const store = await testStore(),
    server = app(store, { password: "testing", secure: true });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    await store.db.close();
  });
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  assert.equal((await fetch(origin + "/health")).status, 200);
  for (const path of ["/", "/api/workspace"])
    assert.equal((await fetch(origin + path)).status, 401);
  const headers = {
    authorization: "Basic " + Buffer.from("user:testing").toString("base64"),
  };
  const workspace = await register(origin, "writer", headers);
  assert.match(workspace, /Secure/);
  assert.equal(
    (
      await fetch(origin + "/api/docs", {
        method: "POST",
        headers: {
          ...headers,
          origin: "https://example.org",
          cookie: workspace,
        },
      })
    ).status,
    403,
  );
});

test("failed replies release the document and context resets only after a reply ends", async (t) => {
  const store = await testStore();
  const gate = Promise.withResolvers<void>();
  let attempts = 0;
  const server = app(store, {
    apiKey: "fixture",
    request: async () => {
      if (++attempts === 1) {
        await gate.promise;
        return new Response("temporarily unavailable", { status: 503 });
      }
      return Response.json({ done: true, message: { content: "Recovered" }, prompt_eval_count: 20, eval_count: 1 });
    },
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    gate.resolve();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await store.db.close();
  });
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const cookie = (await register(origin)).split(";")[0];
  const workspace = await fetch(origin + "/api/workspace", {headers: {cookie}});
  const { docs: [doc] } = await workspace.json();
  const url = origin + "/api/docs/" + doc.id;
  const headers = { cookie };
  const post = (action: string, body?: string) =>
    fetch(url + "/" + action, { method: "POST", headers, body });
  const chat = () => post("chat", JSON.stringify({ prompt: "Hello" }));

  const reply = await chat();
  assert.equal((await chat()).status, 409);
  assert.equal((await post("clear-context")).status, 409);
  gate.resolve();
  const failure = await reply.json();
  assert.equal(failure.type, "error");
  assert.match(failure.text, /503/);

  const retry = await chat();
  const events = (await retry.text()).trim().split("\n").map(line => JSON.parse(line));
  assert.deepEqual(events.map(event => event.type), ["text", "usage", "done"]);
  assert.equal(events[0].text, "Recovered");
  assert.equal(events[1].usage.used, 21);
  const reset = await post("clear-context");
  assert.equal(reset.status, 200);
  assert.equal((await reset.json()).used, null);
  assert.equal((await store.activeHistory(doc.id)).length, 0);
  assert.ok((await store.history(doc.id)).some(message => message.content === "Recovered"));
});

test("malformed requests and failed saves preserve the last committed document", async (t) => {
  const store = await testStore();
  const server = app(store);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await store.db.close();
  });
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const cookie = (await register(origin)).split(";")[0];
  const workspace = await fetch(origin + "/api/workspace", {headers: {cookie}});
  const headers = {cookie};
  const { docs: [doc] } = await workspace.json();
  const url = origin + "/api/docs/" + doc.id;
  const read = async () => (await (await fetch(url, { headers })).json()).doc;
  const initial = await read();
  const save = (body: string) => fetch(url, { method: "PUT", headers, body });
  for (const body of ["{", "null", JSON.stringify({ ...initial, title: "x".repeat(301) }),
    JSON.stringify({ ...initial, revision: -1 })]) {
    assert.equal((await save(body)).status, 400);
  }
  assert.equal((await save(JSON.stringify({ ...initial, revision: 999 }))).status, 409);
  assert.deepEqual(await read(), initial);
  assert.equal((await save(JSON.stringify({ ...initial, title: "Recovered draft" }))).status, 200);
  assert.equal((await read()).revision, initial.revision + 1);
});

test("password login restores the same workspace and sign-out revokes just that session", async t => {
  const store = await testStore(), server = app(store);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await store.db.close();
  });
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const credentials = {username: "Writer", password: "a long test password"};
  const send = (path: string, body: object, cookie = "") => fetch(origin + "/api/" + path, {
    method: "POST", headers: {cookie}, body: JSON.stringify(body),
  });
  const workspace = (cookie = "") => fetch(origin + "/api/workspace", {headers: {cookie}});
  assert.equal((await workspace()).status, 401);
  const first = (await register(origin)).split(";")[0];
  assert.equal((await send("register", credentials)).status, 409);
  assert.equal((await send("login", {...credentials, password: "incorrect password"})).status, 401);
  const login = await send("login", credentials);
  assert.equal(login.status, 200);
  const second = login.headers.get("set-cookie")!.split(";")[0];
  assert.notEqual(second, first);
  assert.deepEqual(await (await workspace(second)).json(), await (await workspace(first)).json());
  assert.equal((await send("logout", {}, first)).status, 200);
  assert.equal((await workspace(first)).status, 401);
  assert.equal((await workspace(second)).status, 200);
  await store.db.query("UPDATE sessions SET expires=now()");
  assert.equal((await workspace(second)).status, 401);
});

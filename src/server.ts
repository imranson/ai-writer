import { authenticate, digest } from "./auth.ts";
import { capacityFor } from "./context.ts";
import { assetRoute } from "./assets.ts";
import { createServer, type IncomingMessage } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash, timingSafeEqual } from "node:crypto";
import { Failure } from "./document.ts";
import { runAgent, defaultModel } from "./agent.ts";
import type { Store } from "./store.ts";
async function payload(req: IncomingMessage) {
  let bytes = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 2500000) throw new Failure(413, "Request too large");
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString());
    if (!value || typeof value !== "object") throw Error();
    return value;
  } catch {
    throw new Failure(400, "Expected a JSON object");
  }
}
export function app(
  store: Store,
  config: {
    apiKey?: string;
    model?: string;
    capacity?: number;
    password?: string;
    request?: typeof fetch;
    assets?: string;
    secure?: boolean;
  } = {},
) {
  const model = config.model ?? defaultModel;
  const context = async (id: string) => ({
    used: await store.usage(id, model),
    capacity: capacityFor(model, config.capacity),
  });
  const active = new Set<string>();
  return createServer(async (req, res) => {
    const path = (req.url ?? "/").split("?")[0],
      method = req.method;
    const json = (value: unknown, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    try {
      if (path === "/health") return json({ ok: true });
      if (config.password) {
        const auth = Buffer.from(
          (req.headers.authorization ?? "").replace(/^Basic /, ""),
          "base64",
        ).toString();
        const digest = (s: string) => createHash("sha256").update(s).digest();
        if (
          !auth.includes(":") ||
          !timingSafeEqual(
            digest(auth.slice(auth.indexOf(":") + 1)),
            digest(config.password),
          )
        ) {
          res.setHeader("WWW-Authenticate", 'Basic realm="Folio"');
          return json({ error: "Workspace password required" }, 401);
        }
      }
      if (!path.startsWith("/api/")) {
        if (method !== "GET" && method !== "HEAD")
          throw new Failure(405, "Method not allowed");
        const asset = assetRoute(path);
        if (!asset) throw new Failure(404, "Not found");
        const file = await readFile(
          join(config.assets ?? "dist", asset.file),
        ).catch(() => {
          throw new Failure(404, "File not found");
        });
        res.setHeader(
          "Content-Security-Policy",
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-src 'self' about:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'none'",
        );
        res.writeHead(200, {
          "Content-Type": asset.type,
          "Cache-Control": asset.cache,
        });
        return res.end(method === "HEAD" ? undefined : file);
      }
      if (
        method !== "GET" &&
        (req.headers["sec-fetch-site"] === "cross-site" ||
          (req.headers.origin &&
            new URL(req.headers.origin).host !== req.headers.host))
      )
        throw new Failure(403, "Cross-origin request");
      const cookie = req.headers.cookie ?? "";
      const token = /(?:^|;\s*)folio_session=([a-f0-9]{64})(?:;|$)/.exec(cookie)?.[1];
      const attributes = "; Path=/; HttpOnly; SameSite=Strict" + (config.secure ? "; Secure" : "");
      if (method === "POST" && (path === "/api/login" || path === "/api/register")) {
        const legacy = /(?:^|;\s*)folio=([a-f0-9]{64})(?:;|$)/.exec(cookie)?.[1];
        const session = await authenticate(store, path === "/api/register", await payload(req), legacy);
        res.setHeader("Set-Cookie", "folio_session=" + session + "; Max-Age=2592000" + attributes);
        return json({ ok: true }, path === "/api/register" ? 201 : 200);
      }
      if (method === "POST" && path === "/api/logout") {
        if (token) await store.db.query("DELETE FROM sessions WHERE digest=$1", [digest(token)]);
        res.setHeader("Set-Cookie", "folio_session=; Max-Age=0" + attributes);
        return json({ ok: true });
      }
      const owner = token && (await store.db.query("SELECT owner FROM sessions WHERE digest=$1 AND expires > now()", [digest(token)])).rows[0]?.owner;
      if (!owner) throw new Failure(401, "Sign in to open your workspace");
      if (path === "/api/workspace" && method === "GET") {
        return json({
          docs: await store.list(owner),
          model: config.model ?? defaultModel,
        });
      }
      if (path === "/api/docs" && method === "POST")
        return json(await store.create(owner), 201);
      const route =
        /^\/api\/docs\/([\w-]+)(?:\/(undo|chat|clear-context))?$/.exec(path);
      if (!route) throw new Failure(404, "Not found");
      const [, id, action] = route,
        doc = await store.get(owner, id);
      if (!action && method === "GET")
        return json({ doc, history: await store.history(id), usage: await context(id) });
      if (action === "clear-context" && method === "POST") {
        if (active.has(id))
          throw new Failure(
            409,
            "Stop the active reply before clearing context",
          );
        await store.clearContext(id);
        return json(await context(id));
      }
      if (!action && method === "PUT") {
        const b = await payload(req);
        return json(await store.save(owner, id, b.revision, b));
      }
      if (action === "undo" && method === "POST")
        return json(await store.undo(owner, id, (await payload(req)).revision));
      if (action === "chat" && method === "POST") {
        const { prompt } = await payload(req);
        if (
          typeof prompt !== "string" ||
          !prompt.trim() ||
          prompt.length > 50000
        )
          throw new Failure(400, "Enter a message of up to 50,000 characters");
        if (active.has(id))
          throw new Failure(
            409,
            "A reply is already running for this document",
          );
        active.add(id);
        const cancel = new AbortController();
        res.on("close", () => cancel.abort());
        res.writeHead(200, {
          "Content-Type": "application/x-ndjson",
          "X-Accel-Buffering": "no",
        });
        res.flushHeaders();
        const emit = (e: unknown) => {
          if (!res.destroyed) res.write(JSON.stringify(e) + "\n");
        };
        try {
          await runAgent({
            store,
            id,
            owner,
            prompt,
            emit,
            apiKey: config.apiKey ?? "",
            model: config.model,
            capacity: config.capacity,
            request: config.request,
            signal: cancel.signal,
          });
        } catch (e) {
          emit({ type: "error", text: (e as Error).message });
        } finally {
          active.delete(id);
          res.end();
        }
        return;
      }
      throw new Failure(405, "Method not allowed");
    } catch (e) {
      return json(
        { error: e instanceof Failure ? e.message : "Request failed" },
        e instanceof Failure ? e.status : 500,
      );
    }
  });
}

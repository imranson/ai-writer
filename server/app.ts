import express from "express";
import { resolve } from "node:path";
import {
  generate,
  readBrief,
  pageLimit,
  field,
  InputError,
  PageLimit,
  defaultModel,
} from "./writing.js";
import { render } from "./render.js";
export function cachePolicy(assetPath?: string) {
  return assetPath && /-[\w-]{8,}\.(?:js|css)$/.test(assetPath)
    ? "public, max-age=31536000, immutable"
    : "no-store";
}
export function createApp(write = generate, print = render) {
  const app = express();
  const root = resolve("out/web");
  let active = 0;
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.set("Cache-Control", cachePolicy());
    next();
  });
  app.get("/health", (_req, res) => res.json({ ok: true }));
  app.get("/api/settings", (_req, res) =>
    res.json({ model: process.env.OLLAMA_MODEL || defaultModel }),
  );
  app.use("/api", express.json({ limit: "1mb" }));
  app.post(["/api/write", "/api/render"], async (req, res) => {
    if (active >= 3) {
      res.status(429).json({ error: "The studio is busy. Try again shortly." });
      return;
    }
    active++;
    try {
      const body = req.body || {};
      if (req.path === "/api/render") {
        res.json(
          await print(
            field(body.source, "HTML source", 160000),
            pageLimit(body.maxPages),
          ),
        );
        return;
      }
      const brief = readBrief(body);
      let raw = await write(brief);
      try {
        res.json(await print(raw, brief.maxPages));
      } catch (error) {
        if (!(error instanceof PageLimit)) throw error;
        raw = await write(
          brief,
          `The previous version took ${error.pages} printed pages. Condense it to at most ${brief.maxPages} pages.`,
        );
        res.json(await print(raw, brief.maxPages));
      }
    } catch (error) {
      res
        .status(error instanceof InputError ? 422 : 502)
        .json({
          error:
            error instanceof Error
              ? error.message
              : "Document could not be prepared.",
        });
    } finally {
      active--;
    }
  });
  app.use("/sample", express.static(resolve(root, "sample")));
  app.use(
    "/assets",
    express.static(resolve(root, "assets"), {
      setHeaders: (res, path) =>
        res.setHeader("Cache-Control", cachePolicy(path)),
    }),
  );
  app.get(["/", "/index.html"], (_req, res) =>
    res.sendFile(resolve(root, "index.html")),
  );
  app.use(
    (
      err: { status?: number },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      res
        .status(err.status || 500)
        .json({ error: "The request could not be read." });
    },
  );
  return app;
}

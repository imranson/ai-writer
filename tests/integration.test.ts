import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { once } from "node:events";
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../server/app.js";
import type { Brief } from "../server/writing.js";

let server: Server, base: string;
const calls: { brief: Brief; correction?: string }[] = [];
const twoPages =
  "<style>h2{break-before:page;color:green}</style><h1>First page</h1><h2>Second page</h2>";
before(async () => {
  server = createApp(async (brief, correction) => {
    calls.push({ brief, correction });
    if (
      brief.instructions === "Overflow" ||
      (!correction && brief.instructions === "Condense")
    )
      return twoPages;
    return "<style>h1{color:green}</style><h1>Edited essay</h1>";
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
});
after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
function post(path: string, body: object) {
  return fetch(base + "/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
const brief = {
  mode: "create",
  instructions: "Condense",
  maxPages: 1,
  format: "Research paper",
  style: "Green ink",
};
test("HTML is fresh on each visit and linked JS and CSS have immutable versioned URLs", async () => {
  for (const path of ["/", "/index.html"]) {
    const response = await fetch(base + path);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const assets = Array.from(
      (await response.text()).matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g),
      (m) => m[1],
    );
    assert.equal(assets.length, 2);
    for (const asset of assets) {
      assert.match(asset, /-[\w-]+\.(js|css)$/);
      const res = await fetch(base + asset);
      assert.equal(res.status, 200);
      assert.match(
        res.headers.get("cache-control")!,
        /max-age=31536000, immutable/,
      );
    }
  }
});
test("revises an over-budget generation once and rejects persistent overflow", async () => {
  const res = await post("write", brief);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).images.length, 1);
  assert.match(calls.at(-1)!.correction!, /2 printed pages/);
  const overflow = await post("write", { ...brief, instructions: "Overflow" });
  assert.equal(overflow.status, 422);
  assert.match((await overflow.json()).error, /2 pages/);
  assert.equal((await post("write", { ...brief, mode: "refine" })).status, 422);
});
test("each preview image matches independent rasterization of the downloadable PDF", async () => {
  const res = await post("render", { source: twoPages, maxPages: 2 });
  assert.equal(res.status, 200);
  const artifact = await res.json();
  assert.equal(artifact.images.length, 2);
  const dir = await mkdtemp(join(tmpdir(), "folio-test-"));
  try {
    const pdf = join(dir, "actual.pdf");
    await writeFile(pdf, Buffer.from(artifact.pdf, "base64"));
    assert.match(
      execFileSync("pdftotext", [pdf, "-"]).toString(),
      /First page[\s\S]+Second page/,
    );
    execFileSync("pdftoppm", [
      "-scale-to",
      "1120",
      "-png",
      pdf,
      join(dir, "proof"),
    ]);
    for (let i = 0; i < 2; i++)
      assert.equal(
        artifact.images[i],
        "data:image/png;base64," +
          (await readFile(join(dir, `proof-${i + 1}.png`))).toString("base64"),
      );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("browser can generate, refine, edit source, navigate pages and download", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(base);
    await page.getByLabel("Document format").fill("Museum guide");
    await page.getByLabel("Visual style").fill("Green ink");
    await page.getByLabel("Writing brief").fill("Welcome visitors");
    await page.getByRole("button", { name: "Generate document" }).click();
    await page.getByText("Rendered document").waitFor();
    assert.equal(calls.at(-1)?.brief.format, "Museum guide");
    assert.equal(calls.at(-1)?.brief.style, "Green ink");
    await page.getByRole("button", { name: "Refine draft" }).click();
    await page.getByLabel("Original draft").fill("Original field notes");
    await page
      .getByLabel("Refinement instructions")
      .fill("Simplify the language");
    const refined = page.waitForResponse((r) => r.url().endsWith("/api/write"));
    await page.getByRole("button", { name: "Refine document" }).click();
    await refined;
    assert.equal(calls.at(-1)?.brief.draft, "Original field notes");
    await page.getByRole("button", { name: "HTML / CSS" }).click();
    await page.getByLabel("Document source").fill(twoPages);
    await page.getByRole("button", { name: "Render changes" }).click();
    await page.getByText("1 / 2").waitFor();
    await page.getByLabel("Next page").click();
    await page.getByText("2 / 2").waitFor();
    await page.getByLabel("Previous page").click();
    const downloading = page.waitForEvent("download");
    await page.getByText("Download PDF").click();
    assert.equal((await downloading).suggestedFilename(), "folio.pdf");
  } finally {
    await browser.close();
  }
});

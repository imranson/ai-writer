import { chromium } from "playwright";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { documentSource, PageLimit } from "./writing.js";

const run = promisify(execFile);
export function printedPages(metadata: string, limit: number) {
  const pages = Number(/^Pages:\s+(\d+)$/m.exec(metadata)?.[1]);
  if (!Number.isSafeInteger(pages) || pages < 1)
    throw new Error("Could not read the printed page count.");
  if (pages > limit) throw new PageLimit(pages, limit);
  return pages;
}

export async function render(raw: string, limit: number) {
  const source = documentSource(raw);
  const dir = await mkdtemp(join(tmpdir(), "folio-"));
  try {
    const path = join(dir, "document.pdf");
    const browser = await chromium.launch({ headless: true });
    let pdf: Buffer;
    try {
      const page = await browser.newPage({
        javaScriptEnabled: false,
        serviceWorkers: "block",
      });
      await page.route("**/*", (route) => route.abort());
      await page.setContent(source, { timeout: 15000 });
      pdf = await page.pdf({
        path,
        format: "A4",
        printBackground: true,
        preferCSSPageSize: true,
      });
    } finally {
      await browser.close();
    }
    const { stdout } = await run("pdfinfo", [path], {
      timeout: 10000,
      env: { ...process.env, LC_ALL: "C" },
    });
    const pages = printedPages(stdout, limit);
    await run(
      "pdftoppm",
      ["-scale-to", "1120", "-png", path, join(dir, "page")],
      { timeout: 60000 },
    );
    const images = [];
    for (let i = 1; i <= pages; i++) {
      const number = String(i).padStart(String(pages).length, "0");
      const image = await readFile(join(dir, `page-${number}.png`));
      images.push("data:image/png;base64," + image.toString("base64"));
    }
    return { source, pdf: pdf.toString("base64"), images };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

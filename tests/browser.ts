import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { app } from "../src/server.ts";
import { testStore } from "./support/store.ts";
import type { AddressInfo } from "node:net";
test("visual editing, concurrent assistant edit, streaming Markdown, undo, PDF, switching and reload", async (t) => {
  const store = await testStore();
  let resume!: () => void;
  const gate = new Promise<void>((r) => (resume = r));
  let round = 0;
  const server = app(store, {
    apiKey: "mock",
    request: async () => {
      if (++round === 1) {
        await gate;
        return new Response(
          JSON.stringify({
            done: true,
            message: {
              tool_calls: [
                {
                  function: {
                    name: "edit_document",
                    arguments: { revision: 1, field: "css", start: 0, removed: "", added: "p {color:green}" },
                  },
                },
              ],
            },
          }),
        );
      }
      return new Response(
        '{"message":{"content":"**Revised"}}\n{"message":{"content":" now**"},"done":true,"prompt_eval_count":4200,"eval_count":20}\n',
      );
    },
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    resume();
    await new Promise<void>((r) => server.close(() => r()));
    await store.db.close();
  });
  const browser = await chromium.launch({
    channel: process.env.CHROME_PATH ? undefined : "chrome",
    executablePath: process.env.CHROME_PATH,
    headless: true,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:" + (server.address() as AddressInfo).port);
  await page.getByRole("button", {name: "Create account"}).click();
  await page.getByLabel("Username").fill("browser-writer");
  await page.getByLabel("Password").fill("a long browser password");
  await page.getByRole("button", {name: "Create account"}).click();
  const editor = page.frameLocator("#page").locator("body");
  await page.getByText("All changes saved").waitFor();
  await editor.fill("First draft");
  await page.getByText("2 words").waitFor();
  await page.getByText("All changes saved").waitFor();
  await page.getByLabel("Message the assistant").fill("Style this draft");
  await page.getByLabel("Send message").click();
  await page.getByText("Working…").waitFor();
  await editor.fill("Human edit during reply");
  resume();
  await page.locator(".assistant strong").waitFor();
  assert.equal(
    await page.locator(".assistant strong").textContent(),
    "Revised now",
  );
  await page.getByText("Editing document", { exact: true }).waitFor();
  assert.equal(await editor.innerText(), "Human edit during reply");
  assert.equal(
    await page.frameLocator("#page").locator("style").last().textContent(),
    "p {color:green}",
  );
  await page
    .getByText("Last context: 4,220 / 1,000,000 tokens (0.4%)")
    .waitFor();
  await page.reload();
  await page
    .getByText("Last context: 4,220 / 1,000,000 tokens (0.4%)")
    .waitFor();
  await page.getByRole("button", { name: "Clear context" }).click();
  await page.getByText("Assistant context cleared", { exact: true }).waitFor();
  await page.getByText("Last context: — / 1,000,000 tokens").waitFor();
  assert.equal(await editor.innerText(), "Human edit during reply");
  await page.getByLabel("Document title").fill("Field notes");
  await page.getByText("All changes saved").waitFor();
  await page.locator("#undo").click();
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLInputElement>("#title")?.value ===
      "Untitled document",
  );
  // Capture the same isolated print document the browser receives in its print dialog.
  await page.evaluate(() => {
    const original = document.body.append.bind(document.body);
    document.body.append = (...args) => {
      original(...args);
      for (const element of args)
        if (element instanceof HTMLIFrameElement) {
          element.contentWindow!.print = () => {
            document.body.dataset.printed =
              element.contentDocument!.body.innerText;
          };
        }
    };
  });
  await page.getByRole("button", { name: "Export PDF" }).click();
  assert.match(
    (await page.locator("body").getAttribute("data-printed")) ?? "",
    /Untitled document[\s\S]+Human edit during reply/,
  );
  const printSource = await page
    .locator("iframe")
    .last()
    .evaluate(
      (f) =>
        (f as HTMLIFrameElement).contentDocument!.documentElement.outerHTML,
    );
  const printTab = await browser.newPage();
  await printTab.setContent(printSource);
  const pdf = await printTab.pdf({ format: "A4" });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.length > 1000);
  await printTab.close();
  await page.getByRole("button", { name: "Documents", exact: true }).click();
  await page.getByText("New document", { exact: false }).click();
  await page.waitForFunction(
    () => !document.querySelector<HTMLDialogElement>("#library")!.open,
  );
  assert.equal(await editor.innerText(), "");
  await page.getByLabel("Document title").fill("Second");
  await page.getByText("All changes saved").waitFor();
  await page.reload();
  await page.getByText("All changes saved").waitFor();
  assert.equal(await page.getByLabel("Document title").inputValue(), "Second");
  await page.getByRole("button", { name: "Documents", exact: true }).click();
  await page.locator("#items").getByText("Untitled document").click();
  await page.locator(".assistant strong").waitFor();
  assert.equal(await editor.innerText(), "Human edit during reply");
  // Simulate a second reader saving the same text before the local autosave.
  await page.evaluate(async () => {
    const id = localStorage.getItem("folio-current"),
      path = "/api/docs/" + id;
    const { doc } = await (await fetch(path)).json();
    await fetch(path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...doc,
        html: "Remote version",
        css: "body{color:navy}",
      }),
    });
  });
  await editor.fill("Local version");
  await page.getByRole("button", { name: "Keep my draft" }).click();
  await page.getByText("All changes saved").waitFor();
  assert.equal(await editor.innerText(), "Local version");
  assert.equal(
    await page.frameLocator("#page").locator("style").last().textContent(),
    "body{color:navy}",
  );
  await editor.focus();
  await editor.press("Home");
  await editor.press("Shift+End");
  await page.getByTitle("Bold", { exact: true }).click();
  await page.getByText("All changes saved").waitFor();
  assert.match(await editor.innerHTML(), /<(b|strong)>/);
  assert.deepEqual(errors, []);
});

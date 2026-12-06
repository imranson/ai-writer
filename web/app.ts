import { usageLabel, resetNotice, type ContextUsage } from "../src/context.ts";
import { merge } from "../src/merge.ts";
import { renderMessage, wordCount, printDocument } from "./presentation.ts";
import type { Content, Document as Draft } from "../src/document.ts";
import type { Event as AgentEvent } from "../src/agent.ts";
import { lines } from "../src/stream.ts";
const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const frame = el<HTMLIFrameElement>("page"),
  title = el<HTMLInputElement>("title"),
  prompt = el<HTMLTextAreaElement>("prompt");
const library = el<HTMLDialogElement>("library"),
  conflict = el<HTMLDialogElement>("conflict");
const bodyCSS =
  'html{overflow:hidden}body{font:18px/1.65 Georgia,serif;color:#29302c;margin:0;min-height:310px;overflow-wrap:anywhere;outline:none}body:empty:before{content:"Start writing…";color:#828c83;pointer-events:none}h1,h2,h3{line-height:1.2}p{margin:.65em 0}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:.3em}blockquote{border-left:3px solid #aabbb0;padding-left:1em}pre{white-space:pre-wrap}';
function setupFrame(f: HTMLIFrameElement, editing: boolean) {
  const doc = f.contentDocument!;
  doc.open();
  doc.write(
    "<!doctype html><html><head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:\"><style></style><style></style></head><body></body></html>",
  );
  doc.close();
  doc.querySelector("style")!.textContent = bodyCSS;
  doc.body.contentEditable = String(editing);
  return doc;
}
const page = setupFrame(frame, true),
  body = page.body,
  userCSS = page.querySelectorAll("style")[1];
let conflictBase: Content | undefined;
let base: Draft,
  dirty = false,
  draftCSS = "",
  cancel: AbortController | undefined,
  timer: ReturnType<typeof setTimeout>,
  queue = Promise.resolve(),
  switching = false;
function serial<T>(fn: () => Promise<T>) {
  const task = queue.then(fn);
  queue = task.then(
    () => {},
    () => {},
  );
  return task;
}
const status = (t: string) => (el("status").textContent = t);
function report(e: unknown) {
  status((e as Error).message);
}
async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const v = await r.json();
  if (!r.ok) throw Object.assign(Error(v.error), { status: r.status });
  return v;
}
const url = () => "/api/docs/" + base.id;
const capture = (): Content => ({
  title: title.value,
  html: body.innerHTML,
  css: draftCSS,
});
function measure() {
  const n = wordCount(body.innerText);
  el("words").textContent = n + " " + (n === 1 ? "word" : "words");
  frame.style.height = Math.max(320, body.scrollHeight + 8) + "px";
}
new ResizeObserver(measure).observe(body);
function apply(d: Draft) {
  base = d;
  dirty = false;
  title.value = d.title;
  draftCSS = d.css;
  userCSS.textContent = d.css;
  if (body.innerHTML !== d.html) {
    const sel = page.getSelection();
    let offset = 0;
    if (sel?.rangeCount) {
      const r = sel.getRangeAt(0).cloneRange();
      r.selectNodeContents(body);
      r.setEnd(sel.focusNode!, sel.focusOffset);
      offset = r.toString().length;
    }
    const focused = document.activeElement === frame;
    body.innerHTML = d.html;
    if (focused) {
      const walker = page.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (offset <= node.textContent!.length) {
          sel?.collapse(node, offset);
          break;
        }
        offset -= node.textContent!.length;
      }
    }
  }
  el<HTMLButtonElement>("undo").disabled = !d.canUndo;
  status("All changes saved");
  measure();
}
async function flush() {
  clearTimeout(timer);
  if (conflict.open) throw Error("Resolve the overlapping edits to continue.");
  while (dirty) {
    const snapshot = capture();
    dirty = false;
    try {
      const fresh = await api<Draft>(url(), "PUT", {
        ...snapshot,
        revision: base.revision,
      });
      if (dirty) {
        const local = capture();
        try {
          const pending = { ...fresh };
          for (const k of ["title", "html", "css"] as const)
            pending[k] = merge(snapshot[k], fresh[k], local[k]);
          apply(pending);
          base = fresh;
          dirty = true;
        } catch (err) {
          conflictBase = snapshot;
          conflict.showModal();
          throw err;
        }
      } else apply(fresh);
    } catch (e) {
      dirty = true;
      if ((e as { status: number }).status === 409 && !conflict.open)
        conflict.showModal();
      throw e;
    }
  }
}
function changed() {
  dirty = true;
  status("Saving…");
  measure();
  clearTimeout(timer);
  timer = setTimeout(() => serial(flush).catch(report), 450);
}
title.oninput = body.oninput = changed;
body.addEventListener("click", (e) => {
  if ((e.target as Element).closest("a")) e.preventDefault();
});
body.addEventListener("drop", (e) => e.preventDefault());
body.addEventListener("paste", (e) => {
  e.preventDefault();
  page.execCommand(
    "insertText",
    false,
    e.clipboardData?.getData("text/plain") ?? "",
  );
});
window.addEventListener("beforeunload", (e) => {
  if (dirty || el("status").textContent === "Saving…") {
    e.preventDefault();
    e.returnValue = "";
  }
});
function command(cmd: string, value?: string) {
  body.focus();
  page.execCommand(cmd, false, value);
  changed();
}
document.querySelectorAll<HTMLButtonElement>("[data-command]").forEach((b) => {
  b.onmousedown = (e) => e.preventDefault();
  b.onclick = () => command(b.dataset.command!);
});
el<HTMLSelectElement>("format").onchange = (e) =>
  command("formatBlock", (e.target as HTMLSelectElement).value);
el("undo").onclick = () =>
  serial(async () => {
    await flush();
    const snap = capture();
    const d = await api<Draft>(url() + "/undo", "POST", {
      revision: base.revision,
    });
    if (dirty) {
      conflictBase = snap;
      conflict.showModal();
    } else apply(d);
  }).catch(report);
conflict.oncancel = (e) => e.preventDefault();
for (const choice of ["mine", "latest"])
  el(choice).onclick = () =>
    serial(async () => {
      const { doc } = await api<{ doc: Draft }>(url());
      conflict.close();
      if (choice === "latest") apply(doc);
      else {
        const ancestor = conflictBase ?? base,
          local = capture(),
          resolved = { ...doc };
        for (const k of ["title", "html", "css"] as const) {
          try {
            resolved[k] = merge(ancestor[k], doc[k], local[k]);
          } catch {
            resolved[k] = local[k];
          }
        }
        apply(resolved);
        base = doc;
        dirty = true;
        await flush();
      }
      conflictBase = undefined;
    }).catch(report);
function message(role: string, text: string) {
  el("intro").hidden = true;
  const node = document.createElement("div");
  node.className = "message " + role;
  if (role === "assistant") node.innerHTML = renderMessage(text);
  else node.textContent = text;
  el("thread").append(node);
  node.scrollIntoView({ block: "nearest" });
  return node;
}
async function openDoc(id: string) {
  if (base) await flush();
  const result = await api<{
    doc: Draft;
    usage: ContextUsage;
    history: { role: string; content: string }[];
  }>("/api/docs/" + id);
  if (dirty) await flush();
  apply(result.doc);
  el("usage").textContent = usageLabel(result.usage);
  el<HTMLButtonElement>("clear-context").disabled = false;
  localStorage.setItem("folio-current", id);
  el("thread")
    .querySelectorAll(".message")
    .forEach((n) => n.remove());
  el("intro").hidden = false;
  for (const m of result.history)
    message(m.role === "reset" ? "activity" : m.role, m.content);
}
async function workspace() {
  const w = await api<{ docs: { id: string; title: string }[]; model: string }>(
    "/api/workspace",
  );
  el("model").textContent = w.model;
  return w;
}
function switchTo(fn: () => Promise<void>) {
  if (switching || cancel) return;
  switching = true;
  serial(fn)
    .catch(report)
    .finally(() => {
      switching = false;
    });
}
el("clear-context").onclick = () =>
  switchTo(async () => {
    const usage = await api<ContextUsage>(url() + "/clear-context", "POST");
    message("activity", resetNotice);
    el("usage").textContent = usageLabel(usage);
  });
el("documents").onclick = () =>
  switchTo(async () => {
    await flush();
    const w = await workspace();
    el("items").replaceChildren();
    for (const d of w.docs) {
      const b = document.createElement("button");
      b.textContent = d.title || "Untitled document";
      b.onclick = () =>
        switchTo(async () => {
          await openDoc(d.id);
          library.close();
        });
      el("items").append(b);
    }
    library.showModal();
  });
library.querySelector<HTMLButtonElement>(".close")!.onclick = () =>
  library.close();
el("create").onclick = () =>
  switchTo(async () => {
    await flush();
    const d = await api<Draft>("/api/docs", "POST");
    await openDoc(d.id);
    library.close();
    title.select();
  });
el("export").onclick = () => {
  const print = document.createElement("iframe");
  print.setAttribute("sandbox", "allow-same-origin allow-modals");
  print.style.cssText = "position:fixed;left:-10000px;top:0;width:800px";
  document.body.append(print);
  const p = setupFrame(print, false);
  printDocument(p, title.value, body.innerHTML, draftCSS);
  print.contentWindow!.onafterprint = () => setTimeout(() => print.remove(), 0);
  print.contentWindow!.print();
};
document.querySelectorAll<HTMLButtonElement>(".suggest").forEach(
  (b) =>
    (b.onclick = () => {
      prompt.value = b.textContent ?? "";
      prompt.focus();
    }),
);
prompt.onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!cancel) el<HTMLFormElement>("compose").requestSubmit();
  }
};
el<HTMLFormElement>("compose").onsubmit = async (e) => {
  e.preventDefault();
  if (cancel) {
    cancel.abort();
    return;
  }
  const input = prompt.value.trim();
  if (!input || !base || switching) return;
  cancel = new AbortController();
  const send = el("send");
  send.textContent = "■";
  send.setAttribute("aria-label", "Stop reply");
  send.title = "Stop reply";
  el<HTMLButtonElement>("clear-context").disabled = true;
  el<HTMLButtonElement>("documents").disabled = true;
  let reply = "",
    bubble: HTMLElement | undefined,
    done = false;
  try {
    await serial(flush);
    prompt.value = "";
    message("user", input);
    const progress = message("activity", "Working…");
    try {
      const res = await fetch(url() + "/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: cancel.signal,
        body: JSON.stringify({ prompt: input }),
      });
      if (!res.ok) throw Error((await res.json()).error);
      for await (const event of lines<AgentEvent>(res.body!)) {
        if (event.type === "usage")
          el("usage").textContent = usageLabel(event.usage);
        if (event.type === "activity") message("activity", event.text);
        if (event.type === "text") {
          reply += event.text;
          bubble ??= message("assistant", "");
          bubble.innerHTML = renderMessage(reply);
          bubble.scrollIntoView({ block: "nearest" });
        }
        if (event.type === "document")
          await serial(async () => {
            await flush();
            if (event.doc.revision > base.revision) apply(event.doc);
          }).catch(report);
        if (event.type === "error") throw Error(event.text);
        if (event.type === "done") done = true;
      }
      if (!done)
        throw Error("Reply interrupted. Send another message to continue.");
    } finally {
      progress.remove();
    }
  } catch (err) {
    message(
      "activity error",
      cancel.signal.aborted ? "Reply stopped" : (err as Error).message,
    );
  } finally {
    cancel = undefined;
    send.textContent = "↑";
    send.setAttribute("aria-label", "Send message");
    send.title = "Send message";
    el<HTMLButtonElement>("clear-context").disabled = false;
    el<HTMLButtonElement>("documents").disabled = false;
    // A tool may have committed just before the browser disconnected.
    serial(async () => {
      await flush();
      const { doc } = await api<{ doc: Draft }>(url());
      if (!dirty && doc.revision > base.revision) apply(doc);
    }).catch(report);
  }
};
let register = false;
const password = el<HTMLInputElement>("password");
el("auth-mode").onclick = () => {
  register = !register;
  el("account-heading").textContent = register ? "Create your Folio account" : "Sign in to Folio";
  el("auth-submit").textContent = register ? "Create account" : "Sign in";
  el("auth-mode").textContent = register ? "Back to sign in" : "Create account";
  password.autocomplete = register ? "new-password" : "current-password";
  password.minLength = register ? 12 : 1;
  el("auth-error").textContent = register ? "Use a password of at least 12 characters." : "";
};
el<HTMLFormElement>("credentials").onsubmit = async event => {
  event.preventDefault();
  const submit = el<HTMLButtonElement>("auth-submit");
  submit.disabled = true;
  try {
    await api(register ? "/api/register" : "/api/login", "POST", {
      username: el<HTMLInputElement>("username").value, password: password.value,
    });
    location.reload();
  } catch (error) {
    el("auth-error").textContent = (error as Error).message;
    submit.disabled = false;
  }
};
el("logout").onclick = () => serial(async () => {
  await flush();
  await api("/api/logout", "POST");
  cancel?.abort();
  location.reload();
}).catch(report);
workspace().then(async w => {
  await openDoc(w.docs.find(d => d.id === localStorage.getItem("folio-current"))?.id ?? w.docs[0].id);
  document.body.classList.remove("signed-out");
  measure();
}).catch(error => {
  if (error.status !== 401) el("auth-error").textContent = error.message;
});

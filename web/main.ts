import "./style.css";

function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
const input = (id: string) => el<HTMLInputElement>(id);
const button = (id: string) => el<HTMLButtonElement>(id);
const source = el<HTMLTextAreaElement>("source");
const status = el("status");
let mode: "create" | "refine" = "create";
let images = ["/sample/page.png"];
let page = 0;
let pdfUrl = "";
let busy = false;
let sample = true;
let renderedSource = "";

function selectMode(nextMode: typeof mode) {
  mode = nextMode;
  for (const name of ["create", "refine"])
    button(name).setAttribute("aria-pressed", String(name === mode));
  if (mode === "refine" && !sample && !input("draft").value) {
    input("draft").value = new DOMParser().parseFromString(
      renderedSource,
      "text/html",
    ).body.innerText;
  }
  el("draft-section").hidden = mode !== "refine";
  input("draft").required = mode === "refine";
  el("brief-label").textContent =
    mode === "refine" ? "Refinement instructions" : "Writing brief";
  button("generate").textContent =
    mode === "refine" ? "Refine document" : "Generate document";
}
button("create").onclick = () => selectMode("create");
button("refine").onclick = () => selectMode("refine");
button("less").onclick = () => input("pages").stepDown();
button("more").onclick = () => input("pages").stepUp();

function showPage(index: number) {
  page = index;
  const sheet = el<HTMLImageElement>("sheet");
  sheet.src = images[page];
  sheet.alt = `Printed page ${page + 1} of ${images.length}`;
  el("count").textContent = `${page + 1} / ${images.length}`;
  button("back").disabled = page === 0;
  button("next").disabled = page === images.length - 1;
  el("canvas").scrollTop = 0;
}
button("back").onclick = () => showPage(page - 1);
button("next").onclick = () => showPage(page + 1);
function viewSource(open: boolean) {
  el("source-panel").hidden = !open;
  el("canvas").hidden = open;
  button("source-tab").setAttribute("aria-pressed", String(open));
  button("preview-tab").setAttribute("aria-pressed", String(!open));
}
button("source-tab").onclick = () => viewSource(true);
button("preview-tab").onclick = () => viewSource(false);
async function update(path: string, payload: object) {
  if (busy) return;
  busy = true;
  el<HTMLFieldSetElement>("controls").disabled = true;
  button("apply").disabled = true;
  source.readOnly = true;
  status.textContent =
    path === "write"
      ? "Writing and typesetting your document…"
      : "Rendering your changes…";
  try {
    const response = await fetch("/api/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not prepare the document.");
    const bytes = Uint8Array.from(atob(result.pdf), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(
      new Blob([bytes], { type: "application/pdf" }),
    );
    el<HTMLAnchorElement>("download").href = url;
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    pdfUrl = url;
    sample = false;
    images = result.images;
    renderedSource = result.source;
    source.value = renderedSource;
    el("kind").textContent = "Rendered document";
    showPage(0);
    viewSource(false);
    status.textContent = "";
  } catch (error) {
    status.textContent =
      error instanceof Error ? error.message : "Request failed.";
  } finally {
    busy = false;
    el<HTMLFieldSetElement>("controls").disabled = false;
    button("apply").disabled = false;
    source.readOnly = false;
  }
}
button("apply").onclick = () => {
  if (input("pages").reportValidity())
    void update("render", {
      source: source.value,
      maxPages: input("pages").valueAsNumber,
    });
};
el("form").onsubmit = (event) => {
  event.preventDefault();
  void update("write", {
    mode,
    format: input("format").value,
    instructions: input("brief").value,
    draft: input("draft").value,
    style: input("style").value,
    maxPages: input("pages").valueAsNumber,
  });
};
source.readOnly = true;
button("source-tab").disabled = true;
fetch("/sample/source.txt")
  .then((r) => {
    if (!r.ok) throw Error();
    return r.text();
  })
  .then((text) => {
    if (sample) {
      renderedSource = text;
      source.value = text;
    }
    button("source-tab").disabled = false;
    source.readOnly = busy;
  })
  .catch(() => {
    button("source-tab").disabled = false;
    source.readOnly = busy;
  });
fetch("/api/settings")
  .then((r) => r.json())
  .then((settings) => {
    el("model").textContent = settings.model;
  })
  .catch(() => {});

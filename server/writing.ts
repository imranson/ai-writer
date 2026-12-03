import sanitize from "sanitize-html";

export class InputError extends Error {}
export class PageLimit extends InputError {
  constructor(
    public pages: number,
    public limit: number,
  ) {
    super(
      `This document fills ${pages} pages. Shorten the source or raise the ${limit}-page limit.`,
    );
  }
}
export const defaultModel = "glm-5.3:cloud";

export function field(
  value: unknown,
  label: string,
  max: number,
  required = true,
) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (required && !value.trim())
  ) {
    throw new InputError(`Enter a valid ${label} (up to ${max} characters).`);
  }
  return value.trim();
}
export function pageLimit(value: unknown) {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 20
  )
    throw new InputError("Choose a page limit between 1 and 20.");
  return value;
}
export function readBrief(body: Record<string, unknown>) {
  if (!["create", "refine"].includes(String(body.mode)))
    throw new InputError("Choose a writing mode.");
  return {
    mode: body.mode as "create" | "refine",
    format: field(body.format, "document format", 150),
    instructions: field(body.instructions, "writing brief", 12000),
    style: field(body.style, "visual style", 1000),
    draft: body.mode === "refine" ? field(body.draft, "draft", 100000) : "",
    maxPages: pageLimit(body.maxPages),
  };
}
export type Brief = ReturnType<typeof readBrief>;
export function messages(brief: Brief, correction?: string) {
  return [
    {
      role: "system",
      content:
        "Write a complete document for the supplied brief. Respond only with one <style> block of print CSS followed by semantic HTML body content. Use normal flowing text, readable type, A4 with 18mm margins. Chromium supplies the page and margins. Let all containers size to their contents. Avoid paper-sized wrappers, min-height, viewport units, extra outer padding, forced page breaks, clipping, external resources, scripts and page rules. Respect the maximum printed pages. Preserve supplied facts when refining. Never invent references, credentials or data. Use placeholders when needed.",
    },
    { role: "user", content: JSON.stringify(brief) },
    ...(correction ? [{ role: "user", content: correction }] : []),
  ];
}
export async function generate(
  brief: Brief,
  correction?: string,
  request = fetch,
) {
  const key = process.env.OLLAMA_API_KEY;
  if (!key)
    throw new Error("Set OLLAMA_API_KEY on the server to enable writing.");
  const model = process.env.OLLAMA_MODEL || defaultModel;
  const response = await request("https://ollama.com/api/chat", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(180000),
    body: JSON.stringify({
      model: model.replace(/:cloud$/, ""),
      stream: false,
      messages: messages(brief, correction),
    }),
  });
  if (!response.ok)
    throw new Error(
      `Ollama Cloud returned HTTP ${response.status}. Check the server's model and API key or try again.`,
    );
  const data = await response.json();
  return field(data.message?.content, "model response", 120000).replace(
    /^\s*```(?:html)?\s*|\s*```\s*$/gi,
    "",
  );
}

const baseStyle =
  "*{box-sizing:border-box}body{margin:0;color:#202922;font:11pt/1.5 Georgia,serif;overflow-wrap:anywhere}h1,h2,h3{break-after:avoid}p{widows:2;orphans:2}table{border-collapse:collapse;max-width:100%}td,th{padding:4px}";
const paperStyle = "@page{size:A4;margin:18mm}";

export function documentSource(raw: string) {
  const styles: string[] = [];
  const body = sanitize(raw, {
    allowedTags: [
      ...sanitize.defaults.allowedTags,
      "style",
      "header",
      "footer",
      "main",
      "section",
      "article",
      "div",
      "span",
    ],
    allowVulnerableTags: true,
    allowedAttributes: {
      "*": ["class", "id", "style"],
      td: ["colspan", "rowspan"],
      th: ["colspan", "rowspan"],
    },
    exclusiveFilter(frame) {
      if (frame.tag === "style") {
        styles.push(
          frame.text.replace(baseStyle, "").replace(paperStyle, "").trim(),
        );
        return true;
      }
      return false;
    },
  });
  if (!sanitize(body, { allowedTags: [], allowedAttributes: {} }).trim())
    throw new InputError("The document needs some text to render.");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'"><style>
${baseStyle}
${styles.join("\n").replace(/<\/style/gi, "")}
${paperStyle}
</style></head><body>${body}</body></html>`;
}

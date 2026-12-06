import type { Content, Document } from "./document.ts";

function integer(value: unknown, name: string, min: number, max: number) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max)
    throw Error(`Use an integer ${name} between ${min} and ${max}`);
  return value;
}

export function findDocument(doc: Document, field: keyof Content, args: Record<string, unknown>) {
  const { query, caseSensitive = true, start = 0, limit = 8, context = 0 } = args;
  if (typeof query !== "string" || !query.length || query.length > 4000)
    throw Error("Use a literal query of 1 to 4000 UTF-16 units");
  if (typeof caseSensitive !== "boolean") throw Error("Use a boolean caseSensitive");

  const text = doc[field];
  const from = integer(start, "start", 0, text.length);
  const to = integer(args.end === undefined ? text.length : args.end, "end", from, text.length);
  const pageSize = integer(limit, "limit", 1, 20);
  const radius = integer(context, "context", 0, 40);
  const range = text.slice(from, to);
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(literal, caseSensitive ? "gu" : "giu");
  const matches: { start: number; end: number; before?: string; after?: string }[] = [];
  let nextStart: number | null = null;
  for (const hit of range.matchAll(pattern)) {
    const start = from + hit.index;
    if (matches.length === pageSize) {
      nextStart = start;
      break;
    }
    const end = start + hit[0].length;
    matches.push(radius ? {
      start, end,
      before: text.slice(Math.max(from, start - radius), start),
      after: text.slice(end, Math.min(to, end + radius)),
    } : { start, end });
  }
  return { revision: doc.revision, field, length: text.length, matches, nextStart };
}

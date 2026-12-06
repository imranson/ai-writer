import { Failure } from "./merge.ts";
export { Failure, merge } from "./merge.ts";
import sanitize from "sanitize-html";

export interface Content {
  title: string;
  html: string;
  css: string;
}
export interface Document extends Content {
  id: string;
  revision: number;
  canUndo: boolean;
}
export const blank: Content = { title: "Untitled document", html: "", css: "" };
export function clean(input: Content): Content {
  for (const k of ["title", "html", "css"] as const) {
    if (
      typeof input[k] !== "string" ||
      input[k].length > (k === "title" ? 300 : 500000)
    )
      throw new Failure(400, "Invalid document " + k);
  }
  return {
    title: input.title,
    css: input.css,
    html: sanitize(input.html, {
      allowedTags: [
        ...sanitize.defaults.allowedTags,
        "span",
        "font",
        "u",
        "s",
        "sub",
        "sup",
        "mark",
        "section",
        "article",
        "hr",
      ],
      allowedAttributes: {
        "*": ["class", "style", "id", "align", "dir"],
        a: ["href", "title"],
        font: ["color", "face", "size"],
        td: ["colspan", "rowspan"],
        th: ["colspan", "rowspan"],
      },
      allowedSchemes: ["https", "http", "mailto"],
    }),
  };
}

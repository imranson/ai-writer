export function assetRoute(path: string) {
  if (path === "/" || path === "/index.html")
    return {
      file: "index.html",
      type: "text/html; charset=utf-8",
      cache: "no-cache",
    };
  const match = /^\/assets\/[\w.-]+-[\w-]{8,}\.(js|css)$/.exec(path);
  if (match)
    return {
      file: path.slice(1),
      type: match[1] === "js" ? "text/javascript" : "text/css",
      cache: "public, max-age=31536000, immutable",
    };
}

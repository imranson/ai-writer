import DOMPurify from 'dompurify';
import { marked } from 'marked';

// Single line breaks matter in letters, sign-offs and contact lines.
marked.setOptions({ gfm: true, breaks: true });

export function renderMarkdown(md: string): string {
  const html = marked.parse(md, { async: false });
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
}

/** Removes wrappers models sometimes add despite instructions. */
export function cleanOutput(text: string): string {
  let t = text.trim();
  const fenced = /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/i.exec(t);
  if (fenced) t = fenced[1].trim();
  t = t.replace(/^(?:here(?:'s| is)|sure|certainly|of course)[^\n]{0,140}:\s*\n+/i, '');
  return t.replace(/⟦\/?SELECTION⟧/g, '');
}

/** Highlights [placeholders] so missing details stand out in the preview. */
export function markPlaceholders(html: string): string {
  return html.replace(/(^|>)([^<]*)/g, (_m, lead: string, text: string) =>
    lead +
    text.replace(/\[(?!\s)([^\]\n]{1,80})\]/g, (whole, inner: string) =>
      // Leave numeric citations such as [1] or [2, 5–7] alone.
      /^[\d\s,–-]+$/.test(inner) ? whole : `<mark class="ph">[${inner}]</mark>`,
    ),
  );
}

/**
 * Maps text selected in the rendered preview back to a range in the Markdown
 * source by ignoring formatting characters and collapsing whitespace.
 */
export function mapSelection(md: string, selected: string): { start: number; end: number } | null {
  const strip = (s: string) => s.replace(/\s+/g, ' ').trim();
  const target = strip(selected.replace(/[*_`~]/g, ''));
  if (target.length < 2) return null;
  let plain = '';
  const map: number[] = [];
  let lineStart = true;
  for (let i = 0; i < md.length; i++) {
    const ch = md[i];
    if (lineStart) {
      const marker = /^(?:#{1,6} |[-*+] (?:\[[ xX]\] )?|\d+[.)] |> ?)/.exec(md.slice(i, i + 12));
      if (marker) {
        i += marker[0].length - 1;
        lineStart = false;
        continue;
      }
    }
    lineStart = ch === '\n';
    if ('*_`~'.includes(ch)) continue;
    if (/\s/.test(ch)) {
      if (plain.endsWith(' ') || plain === '') continue;
      plain += ' ';
      map.push(i);
      continue;
    }
    plain += ch;
    map.push(i);
  }
  const at = plain.indexOf(target);
  if (at < 0 || plain.indexOf(target, at + 1) >= 0) return null;
  const start = map[at];
  let end = map[at + target.length - 1] + 1;
  // Include closing formatting characters (e.g. "**") that directly follow.
  while (end < md.length && '*_`~'.includes(md[end])) end++;
  let s = start;
  while (s > 0 && '*_`~'.includes(md[s - 1])) s--;
  return { start: s, end };
}

export function relativeTime(t: number): string {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

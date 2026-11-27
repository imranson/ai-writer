import DOMPurify from 'dompurify';
import { marked } from 'marked';
import type { SentenceResult } from '../../shared/types';

const OPEN = '';
const MID = '';
const CLOSE = '';

function sanitize(html: string) {
  return DOMPurify.sanitize(html, { ADD_ATTR: ['data-sid', 'data-f'], FORBID_TAGS: ['style', 'form', 'input'] });
}

function decorateMarkers(html: string) {
  return html
    .replace(/\[\[\s*MISSING\s*:\s*([^\]]*?)\s*\]\]/gi, '<span class="missing" title="Information you have not provided yet">missing: $1</span>')
    .replace(/\[(F\d+(?:\s*[,;]\s*F\d+)*)\]/g, (_m, ids: string) =>
      ids
        .split(/\s*[,;]\s*/)
        .map((id) => `<sup class="fm" data-f="${id}">${id.slice(1)}</sup>`)
        .join(''),
    )
    .replace(/\[GK\]/g, '<sup class="gk" title="General knowledge">GK</sup>');
}

/** Render an annotated draft with per-sentence verdict highlighting and clickable fact markers. */
export function renderAnnotated(md: string, sentences: SentenceResult[] = []): string {
  let text = md;
  const verdicts = new Map(sentences.map((s) => [s.id, s.verdict]));
  for (const s of [...sentences].sort((a, b) => b.start - a.start)) {
    if (s.end > text.length || text.slice(s.start, s.end) !== s.text) continue;
    text = text.slice(0, s.start) + OPEN + s.id + MID + text.slice(s.start, s.end) + CLOSE + text.slice(s.end);
  }
  let html = marked.parse(text, { async: false, gfm: true, breaks: false }) as string;
  html = html
    .replace(new RegExp(`${OPEN}(s\\d+)${MID}`, 'g'), (_m, id: string) => `<span class="sent v-${verdicts.get(id) ?? 'none'}" data-sid="${id}">`)
    .replace(new RegExp(CLOSE, 'g'), '</span>');
  return sanitize(decorateMarkers(html));
}

export function renderMarkdown(md: string): string {
  return sanitize(decorateMarkers(marked.parse(md, { async: false, gfm: true }) as string));
}

export function renderInline(md: string): string {
  return sanitize(marked.parseInline(md, { async: false }) as string);
}

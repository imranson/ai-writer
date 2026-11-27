/**
 * Segmentation of instructions (for coverage tracking) and of Markdown drafts
 * (into blocks and sentences, with absolute character offsets).
 */

export interface Span {
  start: number;
  end: number;
  text: string;
}

const ABBREV = new Set([
  'e.g', 'i.e', 'etc', 'vs', 'al', 'dr', 'mr', 'mrs', 'ms', 'prof', 'inc', 'ltd', 'co', 'corp', 'jr', 'sr', 'st',
  'fig', 'figs', 'no', 'nos', 'vol', 'pp', 'p', 'ed', 'eds', 'approx', 'dept', 'univ', 'u.s', 'u.k', 'jan', 'feb',
  'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'cf', 'ca', 'est', 'mt', 'ph.d', 'b.sc',
  'm.sc', 'b.a', 'm.a', 'b.eng', 'm.eng', 'resp', 'op', 'cit', 'viz', 'eq', 'eqs', 'sec', 'ch', 'tab', 'ref', 'refs',
]);

// Fact/GK markers that may trail sentence-final punctuation: "...in 2020. [F3]"
const TRAILING_MARKERS = /^(?:\s*\[(?:F\d+(?:\s*[,;]\s*F\d+)*|GK)\])+/;
const CLOSERS = `"')]}”’*_`;

/** Split `text` (which begins at absolute offset `base`) into sentences. */
export function splitSentences(text: string, base = 0): Span[] {
  const out: Span[] = [];
  let segStart = 0;
  const push = (s: number, e: number) => {
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (e > s) out.push({ start: base + s, end: base + e, text: text.slice(s, e) });
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== '…') continue;
    // skip "[[MISSING: ...]]" internals
    const openMissing = text.lastIndexOf('[[', i);
    if (openMissing >= segStart && text.indexOf(']]', openMissing) > i) continue;

    let j = i + 1;
    while (j < text.length && /[.!?…]/.test(text[j])) j++;
    while (j < text.length && CLOSERS.includes(text[j])) j++;
    const m = TRAILING_MARKERS.exec(text.slice(j));
    if (m) j += m[0].length;

    if (j >= text.length) {
      push(segStart, j);
      segStart = j;
      i = j;
      continue;
    }
    if (!/\s/.test(text[j])) continue;
    let k = j;
    while (k < text.length && /\s/.test(text[k])) k++;
    const next = text[k] ?? '';
    if (!/[\p{Lu}\p{N}"'“‘(\[*_]/u.test(next)) continue;

    if (ch === '.') {
      const before = text.slice(segStart, i);
      const word = (/([\p{L}.]+)$/u.exec(before)?.[1] ?? '').toLowerCase().replace(/^\.+/, '');
      if (ABBREV.has(word)) continue;
      if (/^\p{L}$/u.test(word) && /\p{Lu}/u.test(before.slice(-1))) continue; // initials "J. Smith"
    }
    push(segStart, j);
    segStart = k;
    i = k - 1;
  }
  push(segStart, text.length);
  return out;
}

const BULLET_PREFIX = /^\s*(?:[-*+•▪●]|\d+[.)]|[a-zA-Z][.)]|\(\w+\))\s+/;

/** Segments of an instruction text: lines → sentences → semicolon clauses. */
export function segmentInstructions(text: string): Span[] {
  const out: Span[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    const lineStart = offset;
    offset += line.length + 1;
    const pm = BULLET_PREFIX.exec(line);
    const body = pm ? line.slice(pm[0].length) : line;
    const bodyStart = lineStart + (pm ? pm[0].length : 0);
    for (const s of splitSentences(body, bodyStart)) {
      let cStart = s.start;
      const parts = s.text.split(/;\s+/);
      let cursor = 0;
      for (const part of parts) {
        const idx = s.text.indexOf(part, cursor);
        cursor = idx + part.length;
        const st = s.start + idx;
        cStart = st;
        if (/[\p{L}\p{N}]{2,}/u.test(part)) out.push({ start: cStart, end: cStart + part.length, text: part.trim() });
      }
    }
  }
  return out;
}

/* ----------------------------------------------------------- documents */

export type BlockType = 'heading' | 'paragraph' | 'list_item' | 'table_row' | 'quote';

export interface DocBlock {
  id: string;
  type: BlockType;
  /** offsets of the whole block (including prefix such as "- " or "## ") */
  lineStart: number;
  lineEnd: number;
  /** offsets of the editable content (excluding prefix) */
  start: number;
  end: number;
  prefix: string;
  sentences: Span[];
}

const HEADING = /^(#{1,6})\s+/;
const LIST = /^(\s*)([-*+]|\d+[.)])\s+/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const HR = /^\s*([-*_])(\s*\1){2,}\s*$/;

export function segmentDocument(md: string): DocBlock[] {
  const lines: { text: string; start: number }[] = [];
  let off = 0;
  for (const t of md.split('\n')) {
    lines.push({ text: t, start: off });
    off += t.length + 1;
  }
  const blocks: DocBlock[] = [];
  let n = 0;
  const add = (type: BlockType, lineStart: number, lineEnd: number, prefixLen: number, wholeAsOne = false) => {
    const start = lineStart + prefixLen;
    let end = lineEnd;
    while (end > start && /\s/.test(md[end - 1])) end--;
    const content = md.slice(start, end);
    if (!/[\p{L}\p{N}]/u.test(content)) return;
    n += 1;
    blocks.push({
      id: `B${n}`,
      type,
      lineStart,
      lineEnd,
      start,
      end,
      prefix: md.slice(lineStart, start),
      sentences: wholeAsOne ? [{ start, end, text: content }] : splitSentences(content, start),
    });
  };

  let i = 0;
  let inFence = false;
  while (i < lines.length) {
    const { text, start } = lines[i];
    if (/^\s*(```|~~~)/.test(text)) {
      inFence = !inFence;
      i++;
      continue;
    }
    if (inFence || text.trim() === '' || HR.test(text)) {
      i++;
      continue;
    }
    const lineEnd = start + text.length;
    const h = HEADING.exec(text);
    if (h) {
      add('heading', start, lineEnd, h[0].length, true);
      i++;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(text)) {
      if (!TABLE_SEP.test(text)) add('table_row', start, lineEnd, 0, true);
      i++;
      continue;
    }
    const l = LIST.exec(text);
    if (l) {
      // list item + indented continuation lines
      let j = i + 1;
      while (
        j < lines.length &&
        lines[j].text.trim() !== '' &&
        /^\s{2,}/.test(lines[j].text) &&
        !LIST.test(lines[j].text)
      )
        j++;
      const end = lines[j - 1].start + lines[j - 1].text.length;
      add('list_item', start, end, l[0].length);
      i = j;
      continue;
    }
    if (/^\s*>/.test(text)) {
      const pm = /^\s*>\s?/.exec(text)!;
      add('quote', start, lineEnd, pm[0].length);
      i++;
      continue;
    }
    // paragraph: consecutive plain lines
    let j = i + 1;
    while (
      j < lines.length &&
      lines[j].text.trim() !== '' &&
      !HEADING.test(lines[j].text) &&
      !LIST.test(lines[j].text) &&
      !/^\s*(\||>|```|~~~)/.test(lines[j].text) &&
      !HR.test(lines[j].text)
    )
      j++;
    const end = lines[j - 1].start + lines[j - 1].text.length;
    add('paragraph', start, end, 0);
    i = j;
  }
  return blocks;
}

/** Remove the given [start,end) ranges from text, dropping lines whose content becomes empty. */
export function removeRanges(md: string, ranges: { start: number; end: number }[]): string {
  const sorted = [...ranges].sort((a, b) => b.start - a.start);
  let out = md;
  for (const r of sorted) {
    let s = r.start;
    let e = r.end;
    // swallow one adjacent space so we don't leave double spaces
    if (out[e] === ' ') e++;
    else if (s > 0 && out[s - 1] === ' ') s--;
    out = out.slice(0, s) + out.slice(e);
  }
  // drop list items / headings / quotes left without content
  out = out
    .split('\n')
    .filter((line) => {
      if (line.trim() === '') return true;
      const stripped = line.replace(/^\s*(#{1,6}|[-*+]|\d+[.)]|>)\s*/, '');
      return /[\p{L}\p{N}]/u.test(stripped) || /^\s*(```|~~~|\||[-*_]{3,})/.test(line);
    })
    .join('\n');
  return out.replace(/\n{3,}/g, '\n\n').replace(/[ \t]+\n/g, '\n').trim() + '\n';
}

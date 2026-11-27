/**
 * Deterministic text grounding: locating quotes inside source text.
 * This is the backbone of the anti-hallucination design — an LLM claim that a
 * piece of text "says X" is only accepted if its supporting quote is actually
 * present in the source (exactly, or as a near-verbatim token window).
 */

export function normalizeText(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[​-‍﻿­]/g, '')
    .replace(/(\p{L})-[ \t]*\r?\n\s*(\p{L})/gu, '$1$2') // de-hyphenate PDF line breaks
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/…/g, '...')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const TOKEN_RE = /[\p{L}\p{N}]+/gu;

export function tokenize(s: string): string[] {
  return normalizeText(s).match(TOKEN_RE) ?? [];
}

export interface PreparedText {
  tokens: string[];
  /** For each token, index of the segment it came from (only when prepared from segments). */
  seg?: number[];
  index?: Map<string, number[]>;
}

export function prepare(text: string): PreparedText {
  return { tokens: tokenize(text) };
}

export function prepareSegments(segments: string[]): PreparedText {
  const tokens: string[] = [];
  const seg: number[] = [];
  segments.forEach((s, i) => {
    for (const t of tokenize(s)) {
      tokens.push(t);
      seg.push(i);
    }
  });
  return { tokens, seg };
}

function getIndex(p: PreparedText): Map<string, number[]> {
  if (!p.index) {
    const m = new Map<string, number[]>();
    p.tokens.forEach((t, i) => {
      const arr = m.get(t);
      if (arr) arr.push(i);
      else m.set(t, [i]);
    });
    p.index = m;
  }
  return p.index;
}

export interface QuoteMatch {
  found: boolean;
  score: number;
  start: number; // token index (inclusive)
  end: number; // token index (exclusive)
  method: 'exact' | 'fuzzy' | 'none';
}

const NONE: QuoteMatch = { found: false, score: 0, start: -1, end: -1, method: 'none' };

/**
 * Locate `quote` in prepared text. Exact token-sequence match first; otherwise
 * the best fuzzy window whose in-order-agnostic token overlap is >= threshold.
 */
export function findQuote(p: PreparedText, quote: string, threshold = 0.85): QuoteMatch {
  const q = tokenize(quote);
  if (q.length === 0 || p.tokens.length === 0) return NONE;
  const index = getIndex(p);

  // exact token sequence
  const firstPositions = index.get(q[0]) ?? [];
  for (const pos of firstPositions) {
    let ok = true;
    for (let k = 1; k < q.length; k++) {
      if (p.tokens[pos + k] !== q[k]) {
        ok = false;
        break;
      }
    }
    if (ok) return { found: true, score: 1, start: pos, end: pos + q.length, method: 'exact' };
  }

  if (q.length < 4) return NONE;

  // fuzzy: anchor on the rarest tokens of the quote
  const anchors = q
    .map((t, i) => ({ t, i, n: index.get(t)?.length ?? 0 }))
    .filter((a) => a.n > 0)
    .sort((a, b) => a.n - b.n)
    .slice(0, 4);
  if (anchors.length === 0) return NONE;

  const need = new Map<string, number>();
  for (const t of q) need.set(t, (need.get(t) ?? 0) + 1);
  const winLen = q.length + Math.ceil(q.length * 0.15);
  let best: QuoteMatch = NONE;
  const seen = new Set<number>();
  let evaluations = 0;

  for (const a of anchors) {
    for (const pos of index.get(a.t) ?? []) {
      const start = Math.max(0, pos - a.i - Math.floor((winLen - q.length) / 2));
      if (seen.has(start)) continue;
      seen.add(start);
      if (++evaluations > 4000) break;
      const end = Math.min(p.tokens.length, start + winLen);
      const have = new Map<string, number>();
      let hit = 0;
      let first = -1;
      let last = -1;
      for (let k = start; k < end; k++) {
        const t = p.tokens[k];
        const cap = need.get(t);
        if (!cap) continue;
        const used = have.get(t) ?? 0;
        if (used < cap) {
          have.set(t, used + 1);
          hit++;
          if (first < 0) first = k;
          last = k;
        }
      }
      const score = hit / q.length;
      if (score > best.score) best = { found: score >= threshold, score, start: first, end: last + 1, method: 'fuzzy' };
    }
  }
  return best.score >= threshold ? best : { ...best, found: false };
}

export function containsQuote(text: string | PreparedText, quote: string, threshold = 0.85): boolean {
  const p = typeof text === 'string' ? prepare(text) : text;
  return findQuote(p, quote, threshold).found;
}

/** Case/whitespace-insensitive phrase presence with word boundaries (for include/exclude checks). */
export function containsPhrase(haystack: string, phrase: string): boolean {
  const h = ' ' + tokenize(haystack).join(' ') + ' ';
  const n = tokenize(phrase).join(' ');
  if (!n) return false;
  return h.includes(' ' + n + ' ');
}

export const STOPWORDS = new Set(
  (
    'a an the and or but if then else of to in on at by for with from into onto over under as is are was were be been being ' +
    'it its this that these those there here i me my we our you your he she they them their his her ' +
    'do does did done have has had will would shall should can could may might must also just very really ' +
    'please write make create need needs want wants like use using so such than too not no yes ok okay about'
  ).split(/\s+/),
);

export function contentTokens(tokens: string[]): string[] {
  return tokens.filter((t) => !STOPWORDS.has(t));
}

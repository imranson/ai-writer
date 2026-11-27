/**
 * Deterministic numeric grounding. Fabricated or altered numbers (metrics,
 * dates, amounts) are the most damaging hallucinations in CVs and papers, so
 * every number of consequence in a sentence must literally appear in its evidence.
 */

const NUM_RE = /\d+(?:[.,]\d+)*/g;

function canonical(raw: string): string {
  let s = raw;
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? String(n) : s;
}

export interface NumberToken {
  raw: string;
  value: string;
  significant: boolean;
}

/** Extract numbers. "Insignificant" = bare small integers 0–10 (list counts, "two", section nos.). */
export function extractNumbers(text: string): NumberToken[] {
  const out: NumberToken[] = [];
  for (const m of text.matchAll(NUM_RE)) {
    const raw = m[0];
    const idx = m.index ?? 0;
    const after = text.slice(idx + raw.length, idx + raw.length + 2);
    const before = text.slice(Math.max(0, idx - 1), idx);
    const value = canonical(raw);
    const n = Number(value);
    const decorated = /^\s?%/.test(after) || /[$€£¥]/.test(before);
    const significant = decorated || !(Number.isInteger(n) && n >= 0 && n <= 10 && raw.length <= 2);
    out.push({ raw, value, significant });
  }
  return out;
}

export function numberSet(text: string): Set<string> {
  return new Set(extractNumbers(text).map((t) => t.value));
}

/**
 * Outline helpers shared by server and client. An outline is Markdown:
 *   # Optional document title
 *   ## Section heading (~300 words)
 *   - bullet notes…
 */

export interface OutlineSection {
  heading: string;
  /** Word budget written in the heading, e.g. "(~300 words)". */
  words?: number;
  notes: string;
}

export interface ParsedOutline {
  title?: string;
  sections: OutlineSection[];
}

// "(~300 words)", "[about 1,200 words]", "(~40 words; excluded from the total)"
const BUDGET = /\s*[([]\s*(?:~|≈|about|approx\.?|c\.)?\s*([\d,]+)\s*(?:words?|w)\b[^)\]]*[)\]]\s*$/i;

export function parseOutline(md: string): ParsedOutline {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let title: string | undefined;
  const sections: OutlineSection[] = [];
  let current: OutlineSection | null = null;
  for (const line of lines) {
    const h1 = /^#\s+(.+?)\s*#*\s*$/.exec(line);
    const h2 = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (h1 && !title && sections.length === 0) {
      title = h1[1].replace(BUDGET, '').trim();
      continue;
    }
    if (h2) {
      const m = BUDGET.exec(h2[1]);
      current = { heading: h2[1].replace(BUDGET, '').replace(/\*\*/g, '').trim(), notes: '' };
      if (m) current.words = Number(m[1].replace(/,/g, ''));
      sections.push(current);
      continue;
    }
    if (current) current.notes += (current.notes ? '\n' : '') + line;
  }
  for (const s of sections) s.notes = s.notes.trim();
  return { title, sections };
}

/** Distributes `total` words across sections, honouring (and scaling) stated budgets. */
export function allocateWords(sections: OutlineSection[], total: number): number[] {
  if (sections.length === 0) return [];
  const stated = sections.map((s) => s.words ?? 0);
  const statedSum = stated.reduce((a, b) => a + b, 0);
  const missing = stated.filter((w) => !w).length;
  if (statedSum === 0) return sections.map(() => Math.max(60, Math.round(total / sections.length)));
  // Unbudgeted sections get the average stated budget; then scale everything to the target.
  const avg = statedSum / (sections.length - missing);
  const raw = stated.map((w) => w || avg);
  const rawSum = raw.reduce((a, b) => a + b, 0);
  const scale = total / rawSum;
  return raw.map((w) => Math.max(40, Math.round((w * scale) / 10) * 10));
}

/** Section-by-section drafting pays off only for long documents with a real outline. */
export function shouldDraftBySection(outline: ParsedOutline, totalWords: number): boolean {
  return outline.sections.length >= 3 && totalWords >= 1800;
}

export function countWords(text: string): number {
  const m = text
    .replace(/[#>*_`~|-]+/g, ' ')
    .trim()
    .match(/\S+/g);
  return m ? m.length : 0;
}

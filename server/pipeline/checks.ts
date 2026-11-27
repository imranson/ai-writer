import type { Requirement, RequirementResult } from '../../shared/types.js';
import { containsPhrase, tokenize } from '../text/match.js';

/** Markdown → plain text (for counting & phrase checks). */
export function markdownToPlain(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*([-*+]|\d+[.)])\s+/gm, '')
    .replace(/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/gm, '')
    .replace(/\|/g, ' ')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(\*|_)(.+?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*([-*_])(\s*\1){2,}\s*$/gm, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function countWords(plain: string): number {
  const text = plain.replace(/\[MISSING:[^\]]*\]/g, ' ');
  return (text.match(/[\p{L}\p{N}]+(?:['’\-.][\p{L}\p{N}]+)*/gu) ?? []).length;
}

export function extractHeadings(md: string): string[] {
  const out: string[] = [];
  for (const line of md.split('\n')) {
    const h = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) out.push(h[1]);
    const b = /^\s*\*\*([^*]+)\*\*\s*:?\s*$/.exec(line); // bold-only line used as a heading
    if (b) out.push(b[1]);
  }
  return out;
}

function headingKey(s: string): string {
  return tokenize(s.replace(/^\s*(\d+(\.\d+)*|[ivxlc]+)[.)]?\s+/i, '')).join(' ');
}

const PLACEHOLDER_RE = /\[MISSING:[^\]]*\]|\[\[\s*MISSING\s*:[^\]]*\]\]/gi;

/** Placeholders never count as satisfying (or violating) wording rules. */
function withoutPlaceholders(s: string): string {
  return s.replace(PLACEHOLDER_RE, ' ');
}

function headingInfo(line: string): { level: number; title: string } | null {
  const h = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
  if (h) return { level: h[1].length, title: h[2] };
  const b = /^\s*\*\*([^*]+)\*\*\s*:?\s*$/.exec(line);
  if (b) return { level: 7, title: b[1] };
  return null;
}

/** Markdown under the heading whose title matches `section` (until the next heading of the same or higher level). */
export function sectionText(md: string, section: string): string | null {
  const key = headingKey(section);
  if (!key) return null;
  const lines = md.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const h = headingInfo(lines[i]);
    if (!h) continue;
    const k = headingKey(h.title);
    if (!(k === key || k.includes(key) || key.includes(k))) continue;
    const out: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const n = headingInfo(lines[j]);
      if (n && n.level <= h.level) break;
      out.push(lines[j]);
    }
    return out.join('\n');
  }
  return null;
}

/** Run a deterministic check. Returns null for LLM-checked requirements. */
export function runRuleCheck(req: Requirement, cleanMarkdown: string): RequirementResult | null {
  const check = req.check;
  if (check.kind === 'llm') return null;
  const scopeName = 'section' in check && check.section ? check.section : undefined;
  let scoped = cleanMarkdown;
  if (scopeName) {
    const sec = sectionText(cleanMarkdown, scopeName);
    if (sec === null) {
      return { id: req.id, status: 'fail', method: 'rule', explanation: `Could not find a section headed "${scopeName}" to check this rule against. Add that section with a clear heading.` };
    }
    scoped = sec;
  }
  const where = scopeName ? ` in the "${scopeName}" section` : '';
  const plain = markdownToPlain(scoped);
  const plainNoPh = withoutPlaceholders(plain);
  switch (check.kind) {
    case 'word_count': {
      const n = countWords(plain);
      const okMin = check.min === undefined || n >= check.min;
      const okMax = check.max === undefined || n <= check.max;
      const range = [check.min !== undefined ? `≥ ${check.min}` : '', check.max !== undefined ? `≤ ${check.max}` : '']
        .filter(Boolean)
        .join(' and ');
      return okMin && okMax
        ? { id: req.id, status: 'pass', method: 'rule', evidence: `${n} words${where} (${range || 'any'})` }
        : {
            id: req.id,
            status: 'fail',
            method: 'rule',
            explanation: `${scopeName ? `The "${scopeName}" section` : 'The document'} has ${n} words; required ${range}. ${!okMin ? `Add about ${check.min! - n} words` : `Cut about ${n - check.max!} words`} without adding unsupported facts.`,
          };
    }
    case 'char_count': {
      const n = plain.length;
      const okMin = check.min === undefined || n >= check.min;
      const okMax = check.max === undefined || n <= check.max;
      return okMin && okMax
        ? { id: req.id, status: 'pass', method: 'rule', evidence: `${n} characters${where}` }
        : {
            id: req.id,
            status: 'fail',
            method: 'rule',
            explanation: `${scopeName ? `The "${scopeName}" section` : 'The document'} has ${n} characters; required ${check.min !== undefined ? `≥ ${check.min}` : ''} ${check.max !== undefined ? `≤ ${check.max}` : ''}.`.trim(),
          };
    }
    case 'include_terms': {
      const missing = check.terms.filter((t) => !containsPhrase(plainNoPh, t));
      return missing.length === 0
        ? { id: req.id, status: 'pass', method: 'rule', evidence: `All present: ${check.terms.join(', ')}` }
        : { id: req.id, status: 'fail', method: 'rule', explanation: `Missing required wording${where}: ${missing.map((m) => `"${m}"`).join(', ')}. Placeholders do not count.` };
    }
    case 'exclude_terms': {
      const found = check.terms.filter((t) => containsPhrase(plainNoPh, t));
      return found.length === 0
        ? { id: req.id, status: 'pass', method: 'rule', evidence: `None of: ${check.terms.join(', ')}` }
        : { id: req.id, status: 'fail', method: 'rule', explanation: `Forbidden wording present${where}: ${found.map((m) => `"${m}"`).join(', ')}.` };
    }
    case 'required_headings': {
      const have = extractHeadings(cleanMarkdown).map(headingKey);
      const missing = check.headings.filter((h) => {
        const k = headingKey(h);
        return !have.some((x) => x === k || x.startsWith(k + ' ') || x.endsWith(' ' + k));
      });
      return missing.length === 0
        ? { id: req.id, status: 'pass', method: 'rule', evidence: `Headings present: ${check.headings.join(', ')}` }
        : { id: req.id, status: 'fail', method: 'rule', explanation: `Missing section heading(s): ${missing.map((m) => `"${m}"`).join(', ')}.` };
    }
  }
}

import type { Brief, Fact, ModelSettings, Report, Requirement } from '../../shared/types.js';
import { DOC_TYPE_LABELS } from '../../shared/types.js';
import type { DocBlock } from '../text/segment.js';
import { truncate } from '../util.js';
import { DOC_GUIDANCE } from './presets.js';

export interface WriteContext {
  brief: Brief;
  requirements: Requirement[]; // active requirements only
  facts: Fact[];
  contextDocs: { name: string; content: string; role: string }[];
  sources: { id: string; name: string; citation?: unknown }[];
  settings: ModelSettings;
}

function describeCheck(r: Requirement): string {
  const c = r.check;
  const scope = 'section' in c && c.section ? `; applies only to the "${c.section}" section, which must have that heading` : '';
  return describeKind(c) + (scope ? ` ${scope}` : '');
}

function describeKind(c: Requirement['check']): string {
  switch (c.kind) {
    case 'word_count':
      return ` (word count${c.min !== undefined ? ` ≥ ${c.min}` : ''}${c.max !== undefined ? ` ≤ ${c.max}` : ''}, counted on the final text)`;
    case 'char_count':
      return ` (characters${c.min !== undefined ? ` ≥ ${c.min}` : ''}${c.max !== undefined ? ` ≤ ${c.max}` : ''})`;
    case 'include_terms':
      return ` (must contain verbatim: ${c.terms.map((t) => `"${t}"`).join(', ')})`;
    case 'exclude_terms':
      return ` (must NOT contain: ${c.terms.map((t) => `"${t}"`).join(', ')})`;
    case 'required_headings':
      return ` (headings required: ${c.headings.map((t) => `"${t}"`).join(', ')})`;
    default:
      return '';
  }
}

export function writerSystem(ctx: WriteContext): string {
  const { brief } = ctx;
  const label = DOC_TYPE_LABELS[brief.docType];
  const citing = brief.citationStyle !== 'none';
  const gkRule =
    brief.strictness === 'strict'
      ? `4. Do NOT use general or background knowledge. A sentence without fact markers may only be a heading, a transition, a structural sentence, or an explicitly framed intention/wish that asserts no facts.`
      : `4. You may use widely accepted, uncontroversial general knowledge when genuinely needed; tag each such sentence with [GK]. Never use [GK] for specific numbers, dates, statistics, names of people or studies, or quotations.`;

  return `You are an expert writer of ${label}s. You produce polished, ready-to-use text that satisfies EVERY requirement exactly and contains ZERO fabricated information. Your work is checked sentence-by-sentence by an independent fact-checker and requirement-by-requirement by a reviewer; any unsupported detail will be deleted.

NON-NEGOTIABLE GROUNDING RULES
1. Every factual claim — names, dates, numbers, job titles, employers, qualifications, results, findings, statistics, events, quotations, descriptions of people/organisations/things, cause-and-effect — MUST come from the FACT SHEET. End each such sentence (or bullet, heading, or table row) with the IDs of its supporting facts in square brackets, placed before the final punctuation: "Reduced onboarding time by 30% [F12]." Multiple facts: "[F3][F7]".
2. Never invent, estimate, round, convert, or embellish. Do not upgrade claims (e.g. "contributed" → "led"), add intensity ("significantly"), or combine facts to imply something none of them states. Copy numbers, units, dates and proper names exactly as in the facts.
3. If a requirement needs information that is not in the fact sheet, write a placeholder [[MISSING: what is needed]] instead of inventing it.
${gkRule}
5. Facts are the ONLY source of truth. Context documents (e.g. a job description or style sample) are for tailoring only and are never evidence about the subject.
6. ${citing ? 'Do not write in-text citations, author names-in-parentheses, or a reference list — citations and the bibliography are generated automatically from your fact markers.' : 'Do not add a reference list unless a requirement asks for one.'}
7. Output ONLY the document, in Markdown. No preface, no commentary, no notes to the user.

REQUIREMENTS — every "must" is mandatory; satisfy every "should" unless it conflicts with a "must" or the grounding rules:
${ctx.requirements.length ? ctx.requirements.map((r) => `${r.id} [${r.priority}] ${r.text}${describeCheck(r)}`).join('\n') : '(none extracted — follow the instructions)'}
If a requirement conflicts with the grounding rules, obey the grounding rules and use [[MISSING: ...]].

PROFESSIONAL CONVENTIONS for a ${label} (lower priority than the requirements):
${DOC_GUIDANCE[brief.docType]}`;
}

function factSheet(facts: Fact[]): string {
  if (facts.length === 0) return '(no facts provided — use [[MISSING: ...]] for every factual detail)';
  return facts.map((f) => `[${f.id}] ${f.statement}  (source: ${f.sourceName})`).join('\n');
}

export function writerContext(ctx: WriteContext): string {
  const docs = ctx.contextDocs
    .filter((d) => d.role === 'context' && d.content.trim())
    .map((d) => `=== ${d.name} ===\n${truncate(d.content, 30_000)}`)
    .join('\n\n');
  return `USER INSTRUCTIONS (verbatim — every detail matters):
"""
${ctx.brief.instructions}
"""
${docs ? `\nCONTEXT DOCUMENTS (tailoring/style only — NOT evidence):\n${docs}\n` : ''}
FACT SHEET (the only permitted source of factual claims):
${factSheet(ctx.facts)}`;
}

export function draftUser(ctx: WriteContext): string {
  return `${writerContext(ctx)}

Write the complete ${DOC_TYPE_LABELS[ctx.brief.docType]} now. First, silently plan how each requirement (${ctx.requirements.map((r) => r.id).join(', ') || 'none'}) will be satisfied and which facts support each part. Then output only the finished Markdown document with fact markers.`;
}

export function issuesText(report: Report | null, requirements: Requirement[]): string {
  if (!report) return '';
  const lines: string[] = [];
  const failed = report.requirements.filter((r) => r.status === 'fail');
  if (failed.length) {
    lines.push('Requirement failures:');
    for (const f of failed) {
      const r = requirements.find((x) => x.id === f.id);
      lines.push(`- ${f.id} [${r?.priority ?? 'must'}] ${r?.text ?? ''}\n  problem: ${f.explanation ?? 'not satisfied'}`);
    }
  }
  const bad = report.sentences.filter((s) => s.verdict === 'unsupported' || s.verdict === 'partial');
  if (bad.length) {
    lines.push('Unsupported or partially supported content:');
    for (const s of bad) lines.push(`- [${s.verdict}] "${s.text}"\n  problem: ${s.issue ?? 'not supported by the cited facts'}`);
  }
  return lines.join('\n');
}

export function reviseFullUser(ctx: WriteContext, annotated: string, report: Report | null, feedback?: string): string {
  const issues = issuesText(report, ctx.requirements);
  return `${writerContext(ctx)}

CURRENT DRAFT:
"""
${annotated}
"""
${feedback ? `\nUSER FEEDBACK — highest priority, apply every detail exactly (while keeping all grounding rules):\n"""\n${feedback}\n"""\n` : ''}${issues ? `\nQUALITY REVIEW — fix ALL of the following:\n${issues}\n` : ''}
Return the COMPLETE revised document in Markdown with fact markers. Fix every listed problem; keep everything unaffected unchanged. For unsupported content: rewrite it so the fact sheet fully supports it (with markers), delete it, or replace the needed information with [[MISSING: ...]]. Never fix a problem by inventing information. Make sure every requirement is still satisfied after your changes.`;
}

export function reviseBlocksUser(ctx: WriteContext, annotated: string, blocks: { block: DocBlock; content: string; problems: string[] }[]): string {
  return `${writerContext(ctx)}

FULL DRAFT (for context):
"""
${annotated}
"""

BLOCKS TO FIX:
${blocks
  .map((b) => `${b.block.id} (${b.block.type.replace('_', ' ')}): ${b.content}\n  problems:\n${b.problems.map((p) => `  - ${p}`).join('\n')}`)
  .join('\n\n')}

Return replacements for ONLY these blocks. Keep each block's purpose, style and formatting; fix every problem using only the fact sheet (with fact markers), delete unsupported content, or use [[MISSING: ...]]. Give the block content WITHOUT its Markdown prefix (no leading "- ", "1. " or "## "). Use an empty string to delete a block entirely.

JSON shape: {"blocks":[{"id":"B4","text":"..."}]}`;
}

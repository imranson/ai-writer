import { describe, expect, it } from 'vitest';
import { containsPhrase, findQuote, prepare } from '../server/text/match.js';
import { parseMarkers, stripMarkers, dropInvalidMarkers } from '../server/text/markers.js';
import { extractNumbers } from '../server/text/numbers.js';
import { removeRanges, segmentDocument, segmentInstructions, splitSentences } from '../server/text/segment.js';
import { countWords, markdownToPlain, runRuleCheck } from '../server/pipeline/checks.js';
import { parseLooseJson } from '../server/llm/json.js';
import { stripThinking } from '../server/llm/ollama.js';
import { formatInText, formatReference } from '../server/citations/format.js';
import { renderOutput } from '../server/pipeline/render.js';
import type { Requirement } from '../shared/types.js';

describe('findQuote', () => {
  const src = prepare('Jane Doe led the migra-\ntion of 40 services to Kubernetes in 2021, cutting costs by 18%.');
  it('matches exact quotes across punctuation, case and PDF hyphenation', () => {
    expect(findQuote(src, 'led the migration of 40 services').found).toBe(true);
    expect(findQuote(src, 'CUTTING COSTS BY 18 %').found).toBe(true);
  });
  it('accepts near-verbatim quotes', () => {
    expect(findQuote(src, 'Jane Doe led migration of the 40 services to Kubernetes').found).toBe(true);
  });
  it('rejects fabricated quotes', () => {
    expect(findQuote(src, 'Jane Doe led the migration of 60 services to AWS in 2019').found).toBe(false);
    expect(findQuote(src, 'reduced headcount').found).toBe(false);
  });
});

describe('segmentation', () => {
  it('splits sentences, keeping trailing markers and abbreviations intact', () => {
    const s = splitSentences('Dr. Smith et al. published in 2020 [F1]. Results were strong.[F2][F3] See e.g. Fig. 2 for details.');
    expect(s.map((x) => x.text)).toEqual([
      'Dr. Smith et al. published in 2020 [F1].',
      'Results were strong.[F2][F3]',
      'See e.g. Fig. 2 for details.',
    ]);
  });
  it('does not split inside MISSING placeholders', () => {
    const s = splitSentences('Graduated in [[MISSING: year. Ask user.]] with honours. Next.');
    expect(s).toHaveLength(2);
  });
  it('segments instructions into lines, sentences and clauses with offsets', () => {
    const text = 'Write a CV for me.\n- Keep it to one page; use British English\n- No photo';
    const segs = segmentInstructions(text);
    expect(segs.map((s) => s.text)).toEqual(['Write a CV for me.', 'Keep it to one page', 'use British English', 'No photo']);
    for (const s of segs) expect(text.slice(s.start, s.end).trim()).toBe(s.text);
  });
  it('segments markdown into blocks with correct offsets', () => {
    const md = '# Jane Doe\n\nSoftware engineer [F1]. Loves Go [F2].\n\n- Led migration [F3]\n- Cut costs by 18% [F4]\n\n| a | b |\n|---|---|\n| x | y |\n';
    const blocks = segmentDocument(md);
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'list_item', 'list_item', 'table_row', 'table_row']);
    expect(blocks[1].sentences.map((s) => s.text)).toEqual(['Software engineer [F1].', 'Loves Go [F2].']);
    for (const b of blocks) for (const s of b.sentences) expect(md.slice(s.start, s.end)).toBe(s.text);
  });
  it('removes sentences and empty list items cleanly', () => {
    const md = 'Intro one [F1]. Bad claim. End [F2].\n\n- Keep [F3]\n- Remove me\n';
    const blocks = segmentDocument(md);
    const bad = [blocks[0].sentences[1], blocks[2].sentences[0]];
    expect(removeRanges(md, bad)).toBe('Intro one [F1]. End [F2].\n\n- Keep [F3]\n');
  });
});

describe('markers', () => {
  it('parses, strips and validates markers', () => {
    const s = 'Led a team of 8 [F3, F7][F9]. General point [GK]. Born in [[MISSING: birth year]].';
    expect(parseMarkers(s)).toEqual({ factIds: ['F3', 'F7', 'F9'], gk: true, missing: ['birth year'] });
    expect(stripMarkers(s)).toBe('Led a team of 8. General point. Born in [MISSING: birth year].');
    expect(dropInvalidMarkers('A [F1, F99]. B [F98].', new Set(['F1']))).toBe('A [F1]. B .');
  });
});

describe('numbers', () => {
  it('canonicalises and flags significance', () => {
    const n = extractNumbers('Grew revenue 1,200 to $3.5M (18%) over 3 years in 2021.');
    expect(n.map((x) => [x.value, x.significant])).toEqual([
      ['1200', true],
      ['3.5', true],
      ['18', true],
      ['3', false],
      ['2021', true],
    ]);
  });
});

describe('rule checks', () => {
  const req = (check: Requirement['check']): Requirement => ({ id: 'R1', text: '', quote: '', category: 'other', priority: 'must', origin: 'instruction', check });
  const md = '# Summary\n\nPython and **AWS** expert.\n\n## Experience\n\n- Built things\n';
  it('counts words on plain text', () => {
    expect(markdownToPlain(md)).not.toContain('#');
    expect(countWords(markdownToPlain(md))).toBe(8);
  });
  it('evaluates include/exclude/headings/word limits', () => {
    expect(runRuleCheck(req({ kind: 'include_terms', terms: ['aws', 'python'] }), md)?.status).toBe('pass');
    expect(runRuleCheck(req({ kind: 'include_terms', terms: ['Kubernetes'] }), md)?.status).toBe('fail');
    expect(runRuleCheck(req({ kind: 'exclude_terms', terms: ['expert'] }), md)?.status).toBe('fail');
    expect(runRuleCheck(req({ kind: 'required_headings', headings: ['Experience', 'Summary'] }), md)?.status).toBe('pass');
    expect(runRuleCheck(req({ kind: 'required_headings', headings: ['Education'] }), md)?.status).toBe('fail');
    expect(runRuleCheck(req({ kind: 'word_count', max: 5 }), md)?.status).toBe('fail');
    expect(runRuleCheck(req({ kind: 'llm' }), md)).toBeNull();
  });
  it('matches phrases on word boundaries', () => {
    expect(containsPhrase('We use JavaScript daily', 'Java')).toBe(false);
    expect(containsPhrase('We use Java daily', 'java')).toBe(true);
  });
});

describe('model output handling', () => {
  it('extracts JSON from noisy output and repairs it', () => {
    expect(parseLooseJson('Sure! ```json\n{"a": [1, 2,],}\n```')).toContainEqual({ a: [1, 2] });
    expect(parseLooseJson('reasoning {not json} then {"ok": true}')).toContainEqual({ ok: true });
  });
  it('strips inline thinking', () => {
    expect(stripThinking('<think>hmm</think>\nHello')).toBe('Hello');
    expect(stripThinking('reasoning...</think>Answer')).toBe('Answer');
  });
});

describe('citations', () => {
  const meta = { title: 'Attention is all you need', authors: [{ given: 'Ashish', family: 'Vaswani' }, { given: 'Noam', family: 'Shazeer' }, { given: 'Niki', family: 'Parmar' }], year: 2017, venue: 'NeurIPS', doi: '10.5555/3295222.3295349' };
  it('formats in-text citations', () => {
    expect(formatInText([meta], 'apa')).toBe('(Vaswani et al., 2017)');
    expect(formatInText([meta], 'ieee', [2])).toBe('[2]');
    expect(formatInText([meta], 'mla')).toBe('(Vaswani et al.)');
  });
  it('formats references', () => {
    expect(formatReference(meta, 'apa')).toBe('Vaswani, A., Shazeer, N., & Parmar, N. (2017). Attention is all you need. *NeurIPS*. https://doi.org/10.5555/3295222.3295349');
    expect(formatReference(meta, 'ieee', 1)).toMatch(/^\[1\] A\. Vaswani, N\. Shazeer, and N\. Parmar, "Attention is all you need," \*NeurIPS\*, 2017, doi:/);
  });
  it('renders citations only for cited sources with metadata', () => {
    const facts = [
      { id: 'F1', statement: 's', quote: 'q', sourceId: 'S1', sourceName: 'paper' },
      { id: 'F2', statement: 's', quote: 'q', sourceId: 'S2', sourceName: 'notes' },
    ];
    const out = renderOutput('Transformers use attention [F1]. My notes say so [F2].', facts, [{ id: 'S1', name: 'paper', citation: meta }, { id: 'S2', name: 'notes' }], 'apa');
    expect(out.clean).toBe('Transformers use attention (Vaswani et al., 2017). My notes say so.');
    expect(out.bibliography).toHaveLength(1);
  });
});

describe('scoped rule checks (regression: section limits were applied to the whole document)', () => {
  const req = (check: Requirement['check']): Requirement => ({ id: 'R1', text: '', quote: '', category: 'other', priority: 'must', origin: 'instruction', check });
  const md = '# Jane Doe\n\n## Professional Summary\n\nData analyst with six years of experience in banking.\n\n## Experience\n\n- Built a churn dashboard used by forty managers across the bank\n- Automated weekly risk reporting\n\n## Skills\n\n- SQL — [MISSING: evidence of advanced SQL]\n';
  it('applies word limits to the named section only', () => {
    expect(runRuleCheck(req({ kind: 'word_count', max: 50, section: 'Summary' }), md)?.status).toBe('pass');
    expect(runRuleCheck(req({ kind: 'word_count', max: 5, section: 'summary' }), md)?.status).toBe('fail');
    expect(runRuleCheck(req({ kind: 'word_count', max: 20 }), md)?.status).toBe('fail');
  });
  it('fails clearly when the section is absent', () => {
    const r = runRuleCheck(req({ kind: 'word_count', max: 50, section: 'Education' }), md);
    expect(r?.status).toBe('fail');
    expect(r?.explanation).toMatch(/Education/);
  });
  it('does not let MISSING placeholders satisfy or violate wording rules', () => {
    expect(runRuleCheck(req({ kind: 'include_terms', terms: ['advanced SQL'] }), md)?.status).toBe('fail');
    expect(runRuleCheck(req({ kind: 'exclude_terms', terms: ['advanced'] }), md)?.status).toBe('pass');
  });
});

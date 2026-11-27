import { describe, expect, it } from 'vitest';
import type { ChatOptions, LLM } from '../server/llm/ollama.js';
import { analyze } from '../server/pipeline/analyze.js';
import type { PipelineDeps } from '../server/pipeline/context.js';
import { runGenerate } from '../server/pipeline/orchestrate.js';
import type { GenerateRequest, PipelineEvent } from '../shared/types.js';

type Handler = (system: string, user: string) => string | undefined;

class FakeLLM implements LLM {
  calls: { system: string; user: string }[] = [];
  constructor(
    private handlers: Handler[],
    private draft = '',
  ) {}
  async chat(o: ChatOptions) {
    const system = o.messages.find((m) => m.role === 'system')?.content ?? '';
    const user = o.messages.filter((m) => m.role === 'user').at(-1)?.content ?? '';
    this.calls.push({ system, user });
    for (const h of this.handlers) {
      const r = h(system, user);
      if (r !== undefined) return r;
    }
    throw new Error(`No fake handler for: ${system.slice(0, 80)}`);
  }
  async *stream() {
    for (const piece of this.draft.match(/.{1,20}/gs) ?? []) yield piece;
  }
}

function deps(llm: LLM, events: PipelineEvent[] = []): PipelineDeps {
  return { llm, concurrency: 2, emit: (e) => events.push(e) };
}

const settings = { writer: 'w', verifier: 'v', analyzer: 'a', maxIterations: 2, guard: 'remove_unsupported_and_partial' as const, writerTemperature: 0.4 };

/* ---------------------------------------------------------------- analyze */

describe('analyze', () => {
  const instructions = 'Write my CV in British English.\nKeep it under 400 words; mention my AWS certificate.\nI worked at Acme from 2019 to 2023.\nAlso avoid buzzwords.';

  const llm = new FakeLLM([
    (s) =>
      s.includes('requirements analyst')
        ? JSON.stringify({
            requirements: [
              { text: 'Use British English', quote: 'in British English', category: 'language', check: { kind: 'llm' } },
              { text: 'Keep under 400 words', quote: 'Keep it under 400 words', category: 'length', check: { kind: 'word_count', max: 400 } },
              { text: 'Include a photo', quote: 'include a professional photo', category: 'format' }, // fabricated → dropped
            ],
          })
        : undefined,
    (s, u) => {
      if (!s.includes('auditing a requirements checklist')) return undefined;
      const ids = [...u.matchAll(/(U\d+) \[[^\]]+\]: (.*)/g)].map((m) => ({ id: m[1], text: m[2] }));
      return JSON.stringify({
        segments: ids.map(({ id, text }) =>
          text.includes('AWS')
            ? { id, requirements: [{ text: 'Mention the AWS certificate', quote: 'mention my AWS certificate', category: 'content' }] }
            : text.includes('Acme')
              ? { id, requirements: [], not_instruction_reason: 'background fact' }
              : { id, requirements: [] }, // "avoid buzzwords" deliberately missed by the analyst
        ),
      });
    },
    (s) => (s.includes('You extract facts') ? JSON.stringify({ facts: [{ statement: 'The user worked at Acme from 2019 to 2023.', quote: 'I worked at Acme from 2019 to 2023' }, { statement: 'The user worked at Globex.', quote: 'worked at Globex' }] }) : undefined),
    (s) => (s.includes('strict entailment checker') ? JSON.stringify({ results: [{ n: 1, entailed: true }] }) : undefined),
    (s) => (s.includes('preparing to write') ? JSON.stringify({ questions: [{ question: 'What is your job title at Acme?', reason: 'Needed for experience section' }] }) : undefined),
  ]);

  it('grounds requirements, audits coverage, and never loses an instruction', async () => {
    const a = await analyze(deps(llm), {
      brief: { docType: 'cv', instructions, strictness: 'strict', citationStyle: 'none' },
      guidelines: [],
      sourceFacts: [],
      settings,
    });
    const texts = a.requirements.map((r) => r.text);
    expect(texts).toContain('Use British English');
    expect(texts).toContain('Mention the AWS certificate');
    expect(texts.some((t) => t.includes('avoid buzzwords'))).toBe(true); // auto-added verbatim
    expect(texts).not.toContain('Include a photo');
    expect(a.droppedRequirements.map((d) => d.text)).toContain('Include a photo');
    expect(a.requirements.find((r) => r.text === 'Keep under 400 words')?.check).toEqual({ kind: 'word_count', max: 400 });
    expect(a.requirements.map((r) => r.id)).toEqual(a.requirements.map((_r, i) => `R${i + 1}`));
    expect(a.coverage.segments.find((s) => s.text.includes('Acme'))?.status).toBe('context');
    expect(a.coverage.segments.find((s) => s.text.includes('buzzwords'))?.status).toBe('auto');
    // the hallucinated "Globex" fact has no grounding quote in the instructions → dropped
    expect(a.instructionFacts.map((f) => f.statement)).toEqual(['The user worked at Acme from 2019 to 2023.']);
    expect(a.instructionFactsDropped).toBe(1);
    expect(a.questions).toHaveLength(1);
  });
});

/* --------------------------------------------------------------- generate */

const baseReq: GenerateRequest = {
  brief: { docType: 'cv', instructions: 'Write a short CV.', strictness: 'strict', citationStyle: 'none' },
  requirements: [{ id: 'R1', text: 'Use a Summary heading', quote: '', category: 'structure', priority: 'must', origin: 'instruction', check: { kind: 'required_headings', headings: ['Summary'] } }],
  facts: [
    { id: 'F1', statement: 'Jane Doe is a software engineer.', quote: 'Jane Doe, software engineer', sourceId: 'S1', sourceName: 'cv.pdf' },
    { id: 'F2', statement: 'Jane cut cloud costs by 18% in 2021.', quote: 'cut cloud costs by 18% in 2021', sourceId: 'S1', sourceName: 'cv.pdf' },
  ],
  contextDocs: [],
  sources: [],
  settings,
};

const DRAFT = '# Summary\n\nJane Doe is a software engineer [F1]. She is a world-class leader. She cut cloud costs by 25% in 2021 [F2].\n';

function claimJudge(s: string, u: string) {
  if (!s.includes('rigorous fact-checker')) return undefined;
  const items = [...u.matchAll(/^(\d+)\. SENTENCE[^:]*: (.*)$/gm)];
  return JSON.stringify({
    results: items.map((m) => ({
      n: Number(m[1]),
      verdict: m[2].includes('world-class') ? 'unsupported' : m[2] === 'Summary' ? 'no_claim' : 'supported',
      issue: m[2].includes('world-class') ? '"world-class leader" not in evidence' : '',
    })),
  });
}

describe('generate loop', () => {
  it('detects unsupported claims and fabricated numbers, repairs them with targeted edits', async () => {
    const llm = new FakeLLM(
      [
        claimJudge,
        (s, u) =>
          u.includes('BLOCKS TO FIX')
            ? JSON.stringify({ blocks: [{ id: 'B2', text: 'Jane Doe is a software engineer [F1]. She cut cloud costs by 18% in 2021 [F2].' }] })
            : undefined,
      ],
      DRAFT,
    );
    const events: PipelineEvent[] = [];
    const v = await runGenerate(deps(llm, events), baseReq);
    const first = events.find((e) => e.type === 'report' && e.iteration === 0);
    expect(first && first.type === 'report' && first.report.summary.unsupported).toBe(1);
    // the 25% number is not in F2 → downgraded to partial by the deterministic number check
    expect(first && first.type === 'report' && first.report.sentences.find((s) => s.text.includes('25%'))?.verdict).toBe('partial');
    expect(v.removed).toHaveLength(0);
    expect(v.report?.summary.unsupported).toBe(0);
    expect(v.report?.summary.partial).toBe(0);
    expect(v.report?.requirements[0].status).toBe('pass');
    expect(v.clean).toBe('# Summary\n\nJane Doe is a software engineer. She cut cloud costs by 18% in 2021.\n');
    expect(v.iterations).toBe(1);
  });

  it('final guard removes anything still unverified after the revision budget', async () => {
    const llm = new FakeLLM([claimJudge, (s, u) => (u.includes('BLOCKS TO FIX') ? JSON.stringify({ blocks: [] }) : undefined)], DRAFT.replace('25%', '18%'));
    const v = await runGenerate(deps(llm), baseReq);
    expect(v.removed.map((r) => r.text)).toEqual(['She is a world-class leader.']);
    expect(v.annotated).not.toContain('world-class');
    expect(v.annotatedBeforeGuard).toContain('world-class');
    expect(v.report?.summary.unsupported).toBe(0);
  });
});

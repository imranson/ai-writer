import { z } from 'zod';
import {
  type Analysis,
  type AnalyzeRequest,
  type Check,
  type CoverageSegment,
  type DocType,
  type Fact,
  type KeywordMatch,
  type Question,
  type RawFact,
  type Requirement,
  assembleFacts,
  CheckSchema,
  DOC_TYPE_LABELS,
  REQ_CATEGORIES,
} from '../../shared/types.js';
import { chatJSON } from '../llm/json.js';
import { containsQuote, contentTokens, findQuote, prepare, prepareSegments, tokenize, type PreparedText } from '../text/match.js';
import { numberSet } from '../text/numbers.js';
import { segmentInstructions, type Span } from '../text/segment.js';
import { chunk, chunkText, mapLimit, truncate } from '../util.js';
import { type PipelineDeps, stage } from './context.js';

/* ================================================================ schemas */

const LlmCheck = z
  .object({
    kind: z.string().default('llm'),
    min: z.coerce.number().optional().nullable(),
    max: z.coerce.number().optional().nullable(),
    terms: z.array(z.string()).optional().nullable(),
    headings: z.array(z.string()).optional().nullable(),
    section: z.string().optional().nullable(),
  })
  .partial()
  .optional()
  .nullable();

const LlmRequirement = z.object({
  text: z.string().min(1),
  quote: z.string().optional().nullable(),
  category: z.string().optional().nullable(),
  priority: z.string().optional().nullable(),
  check: LlmCheck,
});
type LlmRequirementT = z.infer<typeof LlmRequirement>;

const RequirementsOut = z.object({ requirements: z.array(LlmRequirement) });

const CoverageOut = z.object({
  segments: z.array(
    z.object({
      id: z.string(),
      requirements: z.array(LlmRequirement).optional().nullable(),
      not_instruction_reason: z.string().optional().nullable(),
    }),
  ),
});

const FactsOut = z.object({ facts: z.array(z.object({ statement: z.string().min(1), quote: z.string().min(1) })) });
const AuditOut = z.object({ results: z.array(z.object({ n: z.coerce.number(), entailed: z.boolean(), problem: z.string().optional().nullable() })) });
const QuestionsOut = z.object({ questions: z.array(z.object({ question: z.string().min(1), reason: z.string().optional().nullable() })) });
const KeywordsOut = z.object({ keywords: z.array(z.object({ term: z.string().min(1), supported_by: z.array(z.string()).optional().nullable() })) });

/* ================================================================ prompts */

const REQ_SYSTEM = `You are a meticulous requirements analyst for a professional writing service. Convert the user's text into an EXHAUSTIVE checklist of atomic, verifiable requirements for the document to be written.

Missing any detail is a critical failure. Inventing a requirement the user did not state is also a failure.

Rules:
1. Atomic: one constraint per requirement. Split compound instructions ("formal and concise, under 300 words" → three requirements).
2. Exhaustive: capture every constraint — content to cover, specific items or facts the user wants mentioned, audience, purpose, tone, voice/person, tense, language and spelling variant, length, structure, sections and their order, formatting (headings, bullets, bold, tables), naming/terminology, things to avoid, citation/referencing rules, and any other preference however small or casually phrased (including ones in parentheses, asides, or at the very end).
3. Grounded: "quote" MUST be copied character-for-character from the provided text — the shortest exact span that expresses the requirement. Never paraphrase inside "quote".
4. "text": a clear, self-contained, testable statement (imperative, e.g. "Keep the summary under 50 words").
5. Do not add generic best practices the user did not ask for. Pure background information (facts about the person or topic) is not a requirement unless the user asks for it to be included or used.
6. "priority": "must" for anything stated plainly or as needed; "should" only for explicitly soft preferences ("ideally", "if possible", "preferably", "nice to have").
7. "check": the most precise mechanical check that applies, otherwise {"kind":"llm"}:
   - {"kind":"word_count","min":N,"max":M} — word limits. "about/around/approximately N words" → min=round(0.9N), max=round(1.1N). "under/at most/no more than/max N" → max=N only. "at least/minimum N" → min=N only. Page limits are NOT word counts (use llm).
   - {"kind":"char_count","min":N,"max":M} — character limits.
   - {"kind":"include_terms","terms":["..."]} — exact words/phrases that must appear verbatim in the document.
   - {"kind":"exclude_terms","terms":["..."]} — words/phrases that must not appear.
   - {"kind":"required_headings","headings":["..."]} — named sections that must appear as headings.
   - {"kind":"llm"} — everything else (tone, coverage of a topic, order, audience, etc.).
   SCOPE: if a word_count/char_count/include_terms/exclude_terms rule applies to ONE part of the document only (e.g. "a summary of at most 50 words", "mention X in the cover note"), add "section":"<that part's heading name, e.g. Summary>". Omit "section" when the rule applies to the whole document.
8. "category": one of ${REQ_CATEGORIES.join(', ')}.

JSON shape: {"requirements":[{"text":"...","quote":"...","category":"content","priority":"must","check":{"kind":"llm"}}]}`;

const COVERAGE_SYSTEM = `You are auditing a requirements checklist for completeness. The listed SEGMENTS of the user's text are not yet covered by any requirement. For EACH segment decide:
- If it states or implies ANY requirement for the document (content to include, style, format, length, things to avoid, audience, etc.), extract ALL such requirements using these rules: atomic; "quote" copied character-for-character from that segment; "text" is a testable imperative; "priority" must/should; "check" as {"kind":"llm"} unless it is a clear word_count/char_count/include_terms/exclude_terms/required_headings check; "category" one of ${REQ_CATEGORIES.join(', ')}.
- Otherwise return no requirements and give "not_instruction_reason" (e.g. "background fact about the user — used as evidence", "greeting", "meta comment about the conversation").
Do not duplicate the EXISTING requirements.

JSON shape: {"segments":[{"id":"U1","requirements":[{"text":"...","quote":"...","category":"...","priority":"must","check":{"kind":"llm"}}],"not_instruction_reason":""}]}`;

function factSystem(kind: 'source' | 'instructions' | 'answers') {
  const extra =
    kind === 'instructions'
      ? `\n7. The SOURCE is the user's writing instructions. Extract only facts about the subject matter (the person, their experience, the topic, data, names, dates they provide) — NOT instructions about how to write. Return an empty list if there are none.`
      : kind === 'answers'
        ? `\n7. The SOURCE contains the user's answers to clarifying questions. Treat each answer as a fact stated by the user (combine the question's context with the answer so each fact is self-contained, but "quote" must come from the answer text).`
        : '';
  return `You extract facts from a SOURCE for a writer who is forbidden to use any information that is not in your list. Extract EVERY distinct, atomic, potentially useful factual statement.

Rules:
1. Atomic: one claim per fact. Split lists of achievements, skills or findings into separate facts; keep tightly bound details together (e.g. job title + employer + dates; a result + its metric + its condition).
2. Self-contained: resolve pronouns and vague references using only the SOURCE ("She" → the person's name if stated).
3. Faithful: do not infer, generalise, embellish, convert units, round numbers, or add outside knowledge. Preserve names, numbers, dates, units and spellings exactly.
4. "quote": an exact, character-for-character excerpt from the SOURCE (max ~300 characters) that directly supports the fact. Never paraphrase in "quote".
5. Skip boilerplate (navigation menus, cookie banners, page numbers, copyright lines, bare reference-list entries).
6. Be exhaustive: it is far worse to omit a usable fact than to include a minor one.${extra}

JSON shape: {"facts":[{"statement":"...","quote":"..."}]}`;
}

const AUDIT_SYSTEM = `You are a strict entailment checker. For each numbered item, decide whether the STATEMENT is fully entailed by its QUOTE (with the source name as context). "entailed": true only if every detail of the statement (names, numbers, dates, scope, qualifiers, strength of claim) is stated in or strictly implied by the quote. Any embellishment, generalisation, added detail or changed number → false, with a short "problem".

JSON shape: {"results":[{"n":1,"entailed":true,"problem":""}]}`;

/* ============================================================ conversion */

function toCheck(raw: LlmRequirementT['check']): Check {
  if (!raw || !raw.kind) return { kind: 'llm' };
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined);
  const strs = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []);
  const section = raw.section?.trim() ? { section: raw.section.trim() } : {};
  let candidate: unknown;
  switch (raw.kind) {
    case 'word_count':
    case 'char_count': {
      const min = num(raw.min);
      const max = num(raw.max);
      if (min === undefined && max === undefined) return { kind: 'llm' };
      candidate = { kind: raw.kind, ...(min !== undefined && { min }), ...(max !== undefined && { max }), ...section };
      break;
    }
    case 'include_terms':
    case 'exclude_terms':
      candidate = { kind: raw.kind, terms: strs(raw.terms), ...section };
      break;
    case 'required_headings':
      candidate = { kind: raw.kind, headings: strs(raw.headings ?? raw.terms) };
      break;
    default:
      return { kind: 'llm' };
  }
  const r = CheckSchema.safeParse(candidate);
  return r.success ? r.data : { kind: 'llm' };
}

function toRequirement(r: LlmRequirementT, origin: Requirement['origin']): Requirement {
  const category = (REQ_CATEGORIES as readonly string[]).includes(r.category ?? '') ? (r.category as Requirement['category']) : 'other';
  return {
    id: '',
    text: r.text.trim(),
    quote: (r.quote ?? '').trim(),
    category,
    priority: /should|soft|optional|nice|prefer/i.test(r.priority ?? '') ? 'should' : 'must',
    origin,
    check: toCheck(r.check),
  };
}

/* ======================================================= requirement extraction */

export interface CorpusPart {
  label: string;
  origin: 'instruction' | 'guideline' | 'feedback';
  text: string;
}

interface PartIndex {
  part: CorpusPart;
  segments: Span[];
  prepared: PreparedText;
  covered: boolean[];
  segTokenRanges: [number, number][];
}

interface Located {
  req: Requirement;
  part: number;
  start: number;
  end: number;
}

function indexPart(part: CorpusPart): PartIndex {
  const segments = segmentInstructions(part.text);
  const prepared = prepareSegments(segments.map((s) => s.text));
  const segTokenRanges: [number, number][] = segments.map(() => [Infinity, -1] as [number, number]);
  prepared.seg!.forEach((si, ti) => {
    const r = segTokenRanges[si];
    r[0] = Math.min(r[0], ti);
    r[1] = Math.max(r[1], ti + 1);
  });
  return { part, segments, prepared, covered: new Array(prepared.tokens.length).fill(false), segTokenRanges };
}

function locate(parts: PartIndex[], req: Requirement): Omit<Located, 'req'> | null {
  if (!req.quote) return null;
  for (let p = 0; p < parts.length; p++) {
    const m = findQuote(parts[p].prepared, req.quote, 0.85);
    if (m.found) return { part: p, start: m.start, end: m.end };
  }
  return null;
}

function segmentCoverage(pi: PartIndex, si: number): number {
  const [a, b] = pi.segTokenRanges[si];
  if (b <= a) return 1;
  const toks = pi.prepared.tokens.slice(a, b);
  const content = toks.map((t, k) => ({ t, k: a + k })).filter((x) => contentTokens([x.t]).length > 0);
  const pool = content.length > 0 ? content : toks.map((t, k) => ({ t, k: a + k }));
  const hit = pool.filter((x) => pi.covered[x.k]).length;
  return hit / pool.length;
}

const COVERED_THRESHOLD = 0.7;

export async function extractRequirements(
  deps: PipelineDeps,
  model: string,
  docType: DocType,
  parts: CorpusPart[],
  existing: Requirement[] = [],
): Promise<{
  requirements: Requirement[];
  segments: CoverageSegment[];
  dropped: Analysis['droppedRequirements'];
  supersedes: string[];
}> {
  const usable = parts.filter((p) => p.text.trim());
  if (usable.length === 0) return { requirements: [], segments: [], dropped: [], supersedes: [] };
  const index = usable.map(indexPart);
  const header = (p: CorpusPart) => `=== ${p.label.toUpperCase()} ===`;
  const corpus = usable.map((p) => `${header(p)}\n${p.text}`).join('\n\n');
  const existingList = existing.filter((r) => !r.superseded).map((r) => `${r.id}: ${r.text}`).join('\n');
  const isFeedback = usable.every((p) => p.origin === 'feedback');

  // ---- pass 1: extraction
  const SupersedeOut = RequirementsOut.extend({ supersedes: z.array(z.string()).optional().nullable() });
  const pass1 = await chatJSON(deps.llm, {
    model,
    system:
      REQ_SYSTEM +
      (isFeedback
        ? `\n\nThe text is FEEDBACK on an existing draft. Existing requirements are listed. Extract the new requirements the feedback introduces, and list in "supersedes" the IDs of existing requirements that the feedback explicitly changes or contradicts (e.g. a new word limit replaces an old one). JSON shape: {"requirements":[...],"supersedes":["R3"]}`
        : ''),
    user: `DOCUMENT TYPE: ${DOC_TYPE_LABELS[docType]}\n\n${existingList ? `EXISTING REQUIREMENTS:\n${existingList}\n\n` : ''}${corpus}`,
    schema: SupersedeOut,
    signal: deps.signal,
  });

  const located: Located[] = [];
  const dropped: Analysis['droppedRequirements'] = [];
  const accept = (r: LlmRequirementT, fallbackOrigin: Requirement['origin']) => {
    const req = toRequirement(r, fallbackOrigin);
    if (!req.text) return;
    const loc = locate(index, req);
    if (!loc) {
      dropped.push({ text: req.text, quote: req.quote, reason: 'Its supporting quote was not found in your text, so it was not trusted.' });
      return;
    }
    req.origin = index[loc.part].part.origin;
    for (let k = loc.start; k < loc.end; k++) index[loc.part].covered[k] = true;
    located.push({ req, ...loc });
  };
  for (const r of pass1.requirements) accept(r, usable[0].origin);

  // ---- pass 2: coverage audit of uncovered segments
  const uncovered: { id: string; part: number; seg: number }[] = [];
  index.forEach((pi, p) =>
    pi.segments.forEach((_s, si) => {
      if (segmentCoverage(pi, si) < COVERED_THRESHOLD) uncovered.push({ id: `U${uncovered.length + 1}`, part: p, seg: si });
    }),
  );
  const context = new Map<string, string>();
  if (uncovered.length > 0) {
    stage(deps, 'requirements', `Coverage audit: re-checking ${uncovered.length} uncovered passage(s)`);
    const listed = located.map((l, i) => `#${i + 1}: ${l.req.text}`).join('\n');
    for (const batch of chunk(uncovered, 40)) {
      const out = await chatJSON(deps.llm, {
        model,
        system: COVERAGE_SYSTEM,
        user: `DOCUMENT TYPE: ${DOC_TYPE_LABELS[docType]}\n\nEXISTING REQUIREMENTS:\n${listed || '(none)'}\n\nSEGMENTS:\n${batch
          .map((u) => `${u.id} [${index[u.part].part.label}]: ${index[u.part].segments[u.seg].text}`)
          .join('\n')}`,
        schema: CoverageOut,
        signal: deps.signal,
      });
      for (const s of out.segments) {
        const u = batch.find((b) => b.id === s.id);
        if (!u) continue;
        const reqs = s.requirements ?? [];
        for (const r of reqs) accept(r, index[u.part].part.origin);
        if (reqs.length === 0 && s.not_instruction_reason) context.set(`${u.part}:${u.seg}`, s.not_instruction_reason);
      }
    }
  }

  // ---- guarantee: anything still uncovered becomes a verbatim requirement
  const segmentsOut: CoverageSegment[] = [];
  index.forEach((pi, p) => {
    pi.segments.forEach((seg, si) => {
      const key = `${p}:${si}`;
      const [a, b] = pi.segTokenRanges[si];
      let status: CoverageSegment['status'] = 'covered';
      let reason: string | undefined;
      if (segmentCoverage(pi, si) < COVERED_THRESHOLD) {
        if (context.has(key)) {
          status = 'context';
          reason = context.get(key);
        } else {
          status = 'auto';
          reason = 'Not captured by the analyst — added verbatim so it cannot be missed.';
          const req: Requirement = {
            id: '',
            text: `Follow this instruction exactly: "${seg.text}"`,
            quote: seg.text,
            category: 'other',
            priority: 'must',
            origin: pi.part.origin === 'guideline' ? 'guideline' : 'auto',
            check: { kind: 'llm' },
          };
          for (let k = a; k < b; k++) pi.covered[k] = true;
          located.push({ req, part: p, start: a, end: b });
        }
      }
      segmentsOut.push({ text: seg.text, part: pi.part.label, status, requirementIds: [], reason });
    });
  });

  // ---- order by position, dedupe, link to segments
  located.sort((x, y) => x.part - y.part || x.start - y.start);
  const seen = new Set<string>();
  const unique = located.filter((l) => {
    const k = tokenize(l.req.text).join(' ') + '|' + JSON.stringify(l.req.check);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  let segCursor = 0;
  index.forEach((pi, p) => {
    pi.segments.forEach((_s, si) => {
      const [a, b] = pi.segTokenRanges[si];
      segmentsOut[segCursor].requirementIds = unique
        .map((l, i) => ({ l, i }))
        .filter(({ l }) => l.part === p && l.start < b && l.end > a)
        .map(({ i }) => `#${i}`);
      segCursor++;
    });
  });

  const supersedes = (pass1.supersedes ?? []).filter((id) => existing.some((r) => r.id === id));
  return { requirements: unique.map((l) => l.req), segments: segmentsOut, dropped, supersedes };
}

/** Assign R-ids, continuing after `startAt`, and resolve "#i" placeholders in segments. */
export function numberRequirements(reqs: Requirement[], segments: CoverageSegment[], startAt = 0): void {
  const map = new Map<string, string>();
  reqs.forEach((r, i) => {
    r.id = `R${startAt + i + 1}`;
    map.set(`#${i}`, r.id);
  });
  for (const s of segments) s.requirementIds = s.requirementIds.map((x) => map.get(x) ?? x);
}

/* ============================================================== facts */

export async function extractFacts(
  deps: PipelineDeps,
  models: { analyzer: string; verifier: string },
  source: { name: string; content: string },
  kind: 'source' | 'instructions' | 'answers' = 'source',
): Promise<{ facts: RawFact[]; dropped: number }> {
  const content = source.content.trim();
  if (!content) return { facts: [], dropped: 0 };
  const chunks = chunkText(content, 12_000);
  const full = prepare(content);
  const fullNumbers = numberSet(content);
  let dropped = 0;

  const perChunk = await mapLimit(chunks, deps.concurrency, async (text, i) => {
    if (chunks.length > 1) stage(deps, 'facts', `Reading "${source.name}" (part ${i + 1}/${chunks.length})`);
    const out = await chatJSON(deps.llm, {
      model: models.analyzer,
      system: factSystem(kind),
      user: `SOURCE NAME: ${source.name}\n\nSOURCE:\n"""\n${text}\n"""`,
      schema: FactsOut,
      signal: deps.signal,
    });
    const prepared = prepare(text);
    const kept: RawFact[] = [];
    for (const f of out.facts) {
      const grounded = findQuote(prepared, f.quote, 0.9).found || findQuote(full, f.quote, 0.9).found;
      const numbersOk = [...numberSet(f.statement)].every((n) => fullNumbers.has(n));
      if (grounded && numbersOk) kept.push({ statement: f.statement.trim(), quote: f.quote.trim() });
      else dropped++;
    }
    return kept;
  });

  // dedupe
  const seen = new Set<string>();
  let facts = perChunk.flat().filter((f) => {
    const k = tokenize(f.statement).join(' ');
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // entailment audit by an independent model: statement must follow from its quote
  if (facts.length > 0) {
    stage(deps, 'facts', `Auditing ${facts.length} facts from "${source.name}"`);
    const batches = chunk(facts, 40);
    const verdicts = await mapLimit(batches, deps.concurrency, async (batch) => {
      const out = await chatJSON(deps.llm, {
        model: models.verifier,
        system: AUDIT_SYSTEM,
        user: `SOURCE NAME: ${source.name}\n\n${batch.map((f, i) => `${i + 1}. STATEMENT: ${f.statement}\n   QUOTE: "${f.quote}"`).join('\n')}`,
        schema: AuditOut,
        signal: deps.signal,
      });
      return batch.map((_f, i) => out.results.find((r) => r.n === i + 1)?.entailed ?? false);
    });
    const flat = verdicts.flat();
    const before = facts.length;
    facts = facts.filter((_f, i) => flat[i]);
    dropped += before - facts.length;
  }
  return { facts: facts.slice(0, 800), dropped };
}

/* ========================================================== questions */

export async function askQuestions(
  deps: PipelineDeps,
  model: string,
  docType: DocType,
  instructions: string,
  requirements: Requirement[],
  facts: Fact[],
): Promise<Question[]> {
  const out = await chatJSON(deps.llm, {
    model,
    system: `You are preparing to write a ${DOC_TYPE_LABELS[docType]}. The writer may ONLY use the listed facts. Identify essential information that is REQUIRED to satisfy the instructions/requirements (or that any competent ${DOC_TYPE_LABELS[docType]} would need) but is NOT present in the facts — information the writer would otherwise have to invent or leave as a placeholder. Ask concise, specific questions, most important first (max 8). Do not ask about things already in the facts, or about style preferences already covered by requirements. If nothing essential is missing, return an empty list.

JSON shape: {"questions":[{"question":"...","reason":"why it is needed"}]}`,
    user: `INSTRUCTIONS:\n"""\n${truncate(instructions, 20_000)}\n"""\n\nREQUIREMENTS:\n${requirements
      .map((r) => `${r.id}: ${r.text}`)
      .join('\n')}\n\nFACTS:\n${facts.length ? truncate(facts.map((f) => `${f.id}: ${f.statement}`).join('\n'), 60_000) : '(none)'}`,
    schema: QuestionsOut,
    signal: deps.signal,
  });
  return out.questions.slice(0, 8).map((q, i) => ({ id: `Q${i + 1}`, question: q.question, reason: q.reason ?? '' }));
}

/* =========================================================== keywords */

export async function matchKeywords(
  deps: PipelineDeps,
  model: string,
  jobDescription: string,
  facts: Fact[],
  verifierModel?: string,
): Promise<{ matched: KeywordMatch[]; gaps: string[] }> {
  const out = await chatJSON(deps.llm, {
    model,
    system: `Extract up to 25 of the most important skills, qualifications, tools, and keywords from the JOB DESCRIPTION, using its exact wording. For each, list the IDs of CANDIDATE FACTS that directly and explicitly demonstrate the candidate has exactly that — not by assumption, analogy, or a related skill.
Be strict:
- Proficiency or seniority qualifiers ("advanced", "senior", "expert", "lead") must themselves be stated in the facts.
- A related but different skill does not count ("stakeholder communication" ≠ "stakeholder management"; "Tableau" ≠ "Looker").
- A job title the candidate has not held does not count.
- The employer's sector counts as background only if a fact states it.
Leave "supported_by" empty when in doubt.

JSON shape: {"keywords":[{"term":"...","supported_by":["F3"]}]}`,
    user: `JOB DESCRIPTION:\n"""\n${truncate(jobDescription, 30_000)}\n"""\n\nCANDIDATE FACTS:\n${truncate(facts.map((f) => `${f.id}: ${f.statement}`).join('\n'), 60_000)}`,
    schema: KeywordsOut,
    signal: deps.signal,
  });
  const byId = new Map(facts.map((f) => [f.id, f]));
  const jd = prepare(jobDescription);
  let matched: KeywordMatch[] = [];
  const gaps: string[] = [];
  for (const k of out.keywords) {
    const term = k.term.trim();
    if (!term || !containsQuote(jd, term, 0.75)) continue; // keyword must really be in the job ad
    const supportedBy = (k.supported_by ?? []).filter((id) => byId.has(id));
    if (supportedBy.length) matched.push({ term, supportedBy });
    else gaps.push(term);
  }

  // independent audit: does the cited evidence really show the candidate has the keyword?
  if (matched.length && verifierModel) {
    const audit = await chatJSON(deps.llm, {
      model: verifierModel,
      system: AUDIT_SYSTEM,
      user: matched
        .map((m, i) => `${i + 1}. STATEMENT: The candidate has: ${m.term}\n   QUOTE: "${m.supportedBy.map((id) => byId.get(id)!.statement).join(' / ')}"`)
        .join('\n'),
      schema: AuditOut,
      signal: deps.signal,
    });
    const kept: KeywordMatch[] = [];
    matched.forEach((m, i) => {
      if (audit.results.find((r) => r.n === i + 1)?.entailed) kept.push(m);
      else gaps.push(m.term);
    });
    matched = kept;
  }
  return { matched, gaps };
}

/* ============================================================ analyze */

export async function analyze(deps: PipelineDeps, req: AnalyzeRequest): Promise<Analysis> {
  const { brief, settings } = req;
  const parts: CorpusPart[] = [
    { label: 'User instructions', origin: 'instruction', text: brief.instructions },
    ...req.guidelines.filter((g) => g.content.trim()).map((g) => ({ label: `Guidelines: ${g.name}`, origin: 'guideline' as const, text: g.content })),
  ];

  stage(deps, 'requirements', 'Extracting every requirement from your instructions');
  const [reqResult, instr] = await Promise.all([
    extractRequirements(deps, settings.analyzer, brief.docType, parts),
    extractFacts(deps, settings, { name: 'Your instructions', content: brief.instructions }, 'instructions'),
  ]);

  const facts = assembleFacts(
    instr.facts,
    req.sourceFacts.map((s) => ({ id: s.sourceId, name: s.sourceName, facts: s.facts })),
  );
  numberRequirements(reqResult.requirements, reqResult.segments);

  stage(deps, 'questions', 'Checking for missing information');
  const [questions, keywords] = await Promise.all([
    askQuestions(deps, settings.analyzer, brief.docType, brief.instructions, reqResult.requirements, facts),
    req.jobDescription?.trim() && (brief.docType === 'cv' || brief.docType === 'cover_letter' || brief.docType === 'personal_statement')
      ? matchKeywords(deps, settings.analyzer, req.jobDescription, facts, settings.verifier)
      : Promise.resolve(undefined),
  ]);

  const requirements = [...reqResult.requirements];
  if (keywords && keywords.matched.length) {
    requirements.push({
      id: `R${requirements.length + 1}`,
      text: `Reflect the job description's wording for these evidenced strengths: ${keywords.matched.map((k) => k.term).join(', ')}`,
      quote: '',
      category: 'content',
      priority: 'should',
      origin: 'keyword',
      check: { kind: 'llm' },
    });
  }

  const counted = reqResult.segments.length;
  const ok = reqResult.segments.filter((s) => s.status !== 'auto').length;
  return {
    requirements,
    instructionFacts: instr.facts,
    instructionFactsDropped: instr.dropped,
    coverage: { segments: reqResult.segments, percent: counted ? Math.round((ok / counted) * 100) : 100 },
    droppedRequirements: reqResult.dropped,
    questions,
    keywords,
    analyzedAt: new Date().toISOString(),
  };
}

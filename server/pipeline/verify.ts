import { z } from 'zod';
import type {
  Fact,
  Report,
  ReportSummary,
  Requirement,
  RequirementResult,
  SentenceResult,
  Strictness,
  Verdict,
} from '../../shared/types.js';
import { chatJSON } from '../llm/json.js';
import { containsQuote, prepare, tokenize } from '../text/match.js';
import { MISSING_RE, parseMarkers, stripMarkers } from '../text/markers.js';
import { extractNumbers, numberSet } from '../text/numbers.js';
import { segmentDocument } from '../text/segment.js';
import { chunk, mapLimit } from '../util.js';
import { countWords, markdownToPlain, runRuleCheck } from './checks.js';
import type { PipelineDeps } from './context.js';

const ClaimsOut = z.object({
  results: z.array(
    z.object({
      n: z.coerce.number(),
      verdict: z.string(),
      issue: z.string().optional().nullable(),
    }),
  ),
});

const ReqOut = z.object({
  results: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      evidence: z.string().optional().nullable(),
      explanation: z.string().optional().nullable(),
    }),
  ),
});

function claimsSystem(strictness: Strictness) {
  return `You are a rigorous fact-checker for a document that must contain ZERO unsupported claims. For each numbered SENTENCE, judge it ONLY against the EVIDENCE listed under it (facts with their verbatim source quotes). Never use outside knowledge to support a claim.

Verdicts:
- "supported": every factual detail is directly stated in, or strictly entailed by, the evidence.
- "partial": the core is supported but at least one detail is not — a number, date, name, scope, qualifier, causal link, intensity ("significantly", "dramatically"), role inflation ("led" when the evidence says "contributed to"), a superlative, or any added specific.
- "unsupported": the main claim is not supported by the evidence, or the sentence makes a factual claim with no evidence cited.
- "no_claim": the sentence asserts nothing checkable — a section heading such as "Experience" or "Methods", a transition, a structural/rhetorical sentence, a greeting or sign-off, a call to action, or an explicitly framed wish/intention of the author ("I would welcome the opportunity to…").${
    strictness === 'assisted'
      ? `\n- "general_knowledge": ONLY for sentences marked [GK-tagged]: a widely accepted, uncontroversial general fact with no specific statistics, dates, names of people/studies, or quotations. If it contains such specifics or is debatable → "unsupported".`
      : ''
  }

Be strict: when in doubt between "supported" and "partial", choose "partial". Descriptive claims about a person or organisation (e.g. "passionate", "innovative", "results-driven") are factual claims and need evidence. For "partial" or "unsupported", "issue" must name the exact unsupported words and why.

JSON shape: {"results":[{"n":1,"verdict":"supported","issue":""}]}`;
}

const REQ_SYSTEM = `You are a demanding quality reviewer. Check the DOCUMENT against each REQUIREMENT independently.
- "pass" only if the requirement is fully and clearly satisfied. Partial compliance is "fail".
- For "pass", "evidence" must be an exact excerpt copied character-for-character from the DOCUMENT that demonstrates compliance, or the literal string "WHOLE_DOCUMENT" when compliance is a global property (tone, person, tense, spelling variant, absence of something, overall order/structure).
- For "fail", "explanation" must state precisely what is missing or wrong and what change would fix it.
- Placeholders such as [MISSING: ...] do NOT satisfy a requirement that needs that information.

JSON shape: {"results":[{"id":"R1","status":"pass","evidence":"...","explanation":""}]}`;

export interface VerifyInput {
  annotated: string;
  requirements: Requirement[];
  facts: Fact[];
  instructions: string;
  strictness: Strictness;
  verifierModel: string;
  /** sentence verdict cache, keyed by normalized text + cited facts (survives across revision iterations) */
  cache: Map<string, { verdict: Verdict; issue?: string }>;
  /** when given, LLM requirement checks are reused and only rule checks are recomputed */
  reuseRequirementResults?: RequirementResult[];
}

const VERDICTS: Verdict[] = ['supported', 'partial', 'unsupported', 'no_claim', 'general_knowledge'];

interface Pending {
  res: SentenceResult;
  plain: string;
  gk: boolean;
  key: string;
  evidence: Fact[];
  numIssues: { raw: string; elsewhere: boolean }[];
  invalid: string[];
}

function finalize(p: Pending, verdict: Verdict, issue: string | undefined, strictness: Strictness) {
  let v = verdict;
  const issues: string[] = issue ? [issue] : [];
  if (v === 'general_knowledge' && strictness === 'strict') {
    v = 'unsupported';
    issues.push('General knowledge is not allowed in strict mode — every claim must come from your sources.');
  }
  const fabricated = p.numIssues.filter((n) => !n.elsewhere).map((n) => n.raw);
  const uncited = p.numIssues.filter((n) => n.elsewhere).map((n) => n.raw);
  if (fabricated.length && v !== 'unsupported') {
    v = p.evidence.length ? 'partial' : 'unsupported';
    issues.push(`Number(s) ${fabricated.join(', ')} appear in no source or instruction.`);
  }
  if (uncited.length && v === 'supported') {
    v = 'partial';
    issues.push(`Number(s) ${uncited.join(', ')} are not in the cited facts — cite the fact that contains them or remove them.`);
  }
  if (p.invalid.length) issues.push(`Cites unknown fact id(s): ${p.invalid.join(', ')}.`);
  p.res.verdict = v;
  p.res.issue = issues.length ? issues.join(' ') : undefined;
}

export async function verifyDraft(deps: PipelineDeps, input: VerifyInput): Promise<Report> {
  const { annotated, facts, strictness } = input;
  const factMap = new Map(facts.map((f) => [f.id, f]));
  const allowedNumbers = numberSet([input.instructions, ...facts.map((f) => `${f.statement} ${f.quote}`)].join('\n'));
  const blocks = segmentDocument(annotated);
  const sentences: SentenceResult[] = [];
  const pending: Pending[] = [];
  let n = 0;

  for (const block of blocks) {
    for (const s of block.sentences) {
      n += 1;
      const { factIds, gk, missing } = parseMarkers(s.text);
      const valid = factIds.filter((id) => factMap.has(id));
      const invalid = factIds.filter((id) => !factMap.has(id));
      const plain = stripMarkers(s.text, { keepMissing: false });
      const res: SentenceResult = { id: `s${n}`, blockId: block.id, start: s.start, end: s.end, text: s.text, factIds: valid, verdict: 'no_claim' };
      sentences.push(res);
      if (!/[\p{L}\p{N}]{2,}/u.test(markdownToPlain(plain))) {
        res.verdict = missing.length ? 'missing' : 'no_claim';
        continue;
      }
      const evidence = valid.map((id) => factMap.get(id)!);
      const evNums = numberSet(evidence.map((f) => `${f.statement} ${f.quote}`).join(' '));
      const numIssues = extractNumbers(plain)
        .filter((t) => t.significant && !evNums.has(t.value))
        .map((t) => ({ raw: t.raw, elsewhere: allowedNumbers.has(t.value) }));
      const key = `${tokenize(plain).join(' ')}|${[...valid].sort().join(',')}|${gk ? 'gk' : ''}|${strictness}`;
      const p: Pending = { res, plain, gk, key, evidence, numIssues, invalid };
      const cached = input.cache.get(key);
      if (cached) finalize(p, cached.verdict, cached.issue, strictness);
      else pending.push(p);
    }
  }

  // ---- LLM claim verification (batched, parallel)
  await mapLimit(chunk(pending, 12), deps.concurrency, async (batch) => {
    const user = batch
      .map((p, i) => {
        const ev = p.evidence.length
          ? p.evidence.map((f) => `   - ${f.id} (${f.sourceName}): ${f.statement}\n     quote: "${f.quote}"`).join('\n')
          : '   (no evidence cited)';
        return `${i + 1}. SENTENCE${p.gk ? ' [GK-tagged]' : ''}: ${p.plain}\n   EVIDENCE:\n${ev}`;
      })
      .join('\n\n');
    const out = await chatJSON(deps.llm, {
      model: input.verifierModel,
      system: claimsSystem(strictness),
      user,
      schema: ClaimsOut,
      signal: deps.signal,
    });
    batch.forEach((p, i) => {
      const r = out.results.find((x) => x.n === i + 1);
      const raw = (r?.verdict ?? '').toLowerCase().replace(/[\s-]+/g, '_') as Verdict;
      const verdict: Verdict = VERDICTS.includes(raw) ? raw : 'unsupported';
      const issue = r ? r.issue || undefined : 'Verifier returned no verdict for this sentence.';
      if (r && VERDICTS.includes(raw)) input.cache.set(p.key, { verdict, issue });
      finalize(p, verdict, issue, strictness);
    });
  });

  // ---- requirements
  const active = input.requirements.filter((r) => !r.superseded);
  const clean = stripMarkers(annotated, { keepMissing: true });
  const cleanPrepared = prepare(clean);
  const results = new Map<string, RequirementResult>();
  const llmReqs: Requirement[] = [];
  for (const r of active) {
    const rule = runRuleCheck(r, clean);
    if (rule) results.set(r.id, rule);
    else llmReqs.push(r);
  }
  if (input.reuseRequirementResults) {
    for (const r of llmReqs) {
      const prev = input.reuseRequirementResults.find((x) => x.id === r.id);
      results.set(r.id, prev ?? { id: r.id, status: 'fail', method: 'llm', explanation: 'Not assessed.' });
    }
  } else if (llmReqs.length) {
    await mapLimit(chunk(llmReqs, 30), deps.concurrency, async (batch) => {
      const out = await chatJSON(deps.llm, {
        model: input.verifierModel,
        system: REQ_SYSTEM,
        user: `REQUIREMENTS:\n${batch.map((r) => `${r.id} [${r.priority}]: ${r.text}${r.quote ? `\n   (user's words: "${r.quote}")` : ''}`).join('\n')}\n\nDOCUMENT:\n"""\n${clean}\n"""`,
        schema: ReqOut,
        signal: deps.signal,
      });
      for (const r of batch) {
        const x = out.results.find((y) => y.id.trim() === r.id);
        if (!x) {
          results.set(r.id, { id: r.id, status: 'fail', method: 'llm', explanation: 'The reviewer did not assess this requirement; make sure it is clearly satisfied.' });
          continue;
        }
        const pass = /^pass/i.test(x.status);
        const evidence = (x.evidence ?? '').trim();
        if (pass && evidence !== 'WHOLE_DOCUMENT' && (!evidence || !containsQuote(cleanPrepared, evidence, 0.8))) {
          results.set(r.id, {
            id: r.id,
            status: 'fail',
            method: 'llm',
            explanation: 'The reviewer claimed compliance but could not quote text that demonstrates it. Make compliance explicit and unmistakable.',
          });
          continue;
        }
        results.set(r.id, pass ? { id: r.id, status: 'pass', method: 'llm', evidence } : { id: r.id, status: 'fail', method: 'llm', explanation: x.explanation || 'Not satisfied.' });
      }
    });
  }

  const requirements = active.map((r) => results.get(r.id)!).filter(Boolean);
  const missingPlaceholders = [...annotated.matchAll(MISSING_RE)].map((m) => m[1]);
  const count = (v: Verdict) => sentences.filter((s) => s.verdict === v).length;
  const summary: ReportSummary = {
    sentences: sentences.length,
    supported: count('supported'),
    partial: count('partial'),
    unsupported: count('unsupported'),
    noClaim: count('no_claim'),
    generalKnowledge: count('general_knowledge'),
    missing: missingPlaceholders.length,
    requirementsPassed: requirements.filter((r) => r.status === 'pass').length,
    requirementsFailed: requirements.filter((r) => r.status === 'fail').length,
    mustFailed: requirements.filter((r) => r.status === 'fail' && active.find((a) => a.id === r.id)?.priority === 'must').length,
    words: countWords(markdownToPlain(clean)),
  };
  return { sentences, requirements, summary, missingPlaceholders };
}

/** Lower is better. Used to keep the best draft across revision iterations. */
export function reportScore(r: Report): number {
  const shouldFailed = r.summary.requirementsFailed - r.summary.mustFailed;
  return r.summary.unsupported * 4 + r.summary.partial * 2 + r.summary.mustFailed * 4 + shouldFailed + r.summary.missing * 0.5;
}

export function reportIsClean(r: Report): boolean {
  return r.summary.unsupported === 0 && r.summary.partial === 0 && r.summary.requirementsFailed === 0;
}

import { z } from 'zod';
import type {
  GenerateRequest,
  RefineRequest,
  Report,
  Requirement,
  Verdict,
  Version,
  VerifyRequest,
} from '../../shared/types.js';
import { chatJSON } from '../llm/json.js';
import { containsQuote, prepare } from '../text/match.js';
import { dropInvalidMarkers, stripMarkers } from '../text/markers.js';
import { removeRanges, segmentDocument } from '../text/segment.js';
import { extractRequirements, numberRequirements } from './analyze.js';
import { type PipelineDeps, stage } from './context.js';
import { draftUser, reviseBlocksUser, reviseFullUser, type WriteContext, writerSystem } from './prompts.js';
import { renderOutput } from './render.js';
import { reportIsClean, reportScore, verifyDraft } from './verify.js';

export type VersionResult = Omit<Version, 'id' | 'label' | 'createdAt' | 'facts'>;

type Cache = Map<string, { verdict: Verdict; issue?: string }>;

function cleanModelDocument(s: string): string {
  let out = s.trim();
  // unwrap a whole-document code fence
  const fence = /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/i.exec(out);
  if (fence) out = fence[1];
  return out.trim() + '\n';
}

function activeRequirements(reqs: Requirement[]) {
  return reqs.filter((r) => !r.superseded);
}

function makeContext(req: GenerateRequest, requirements = req.requirements): WriteContext {
  return {
    brief: req.brief,
    requirements: activeRequirements(requirements),
    facts: req.facts,
    contextDocs: req.contextDocs,
    sources: req.sources,
    settings: req.settings,
  };
}

/* ------------------------------------------------------------ writing */

async function streamDraft(deps: PipelineDeps, ctx: WriteContext): Promise<string> {
  let text = '';
  for await (const piece of deps.llm.stream({
    model: ctx.settings.writer,
    messages: [
      { role: 'system', content: writerSystem(ctx) },
      { role: 'user', content: draftUser(ctx) },
    ],
    temperature: ctx.settings.writerTemperature,
    signal: deps.signal,
  })) {
    text += piece;
    deps.emit({ type: 'delta', text: piece });
  }
  if (!text.trim()) throw new Error('The writer model returned an empty document.');
  return cleanModelDocument(text);
}

async function reviseFull(deps: PipelineDeps, ctx: WriteContext, annotated: string, report: Report | null, feedback?: string): Promise<string> {
  const out = await deps.llm.chat({
    model: ctx.settings.writer,
    messages: [
      { role: 'system', content: writerSystem(ctx) },
      { role: 'user', content: reviseFullUser(ctx, annotated, report, feedback) },
    ],
    temperature: Math.min(ctx.settings.writerTemperature, 0.3),
    signal: deps.signal,
  });
  return out.trim() ? cleanModelDocument(out) : annotated;
}

const PatchOut = z.object({ blocks: z.array(z.object({ id: z.string(), text: z.string() })) });

/** Targeted repair: only blocks containing flagged sentences are rewritten; the rest is untouched. */
async function reviseBlocks(deps: PipelineDeps, ctx: WriteContext, annotated: string, report: Report): Promise<string> {
  const blocks = segmentDocument(annotated);
  const flagged = new Map<string, string[]>();
  for (const s of report.sentences) {
    if (s.verdict !== 'unsupported' && s.verdict !== 'partial') continue;
    const list = flagged.get(s.blockId) ?? [];
    list.push(`[${s.verdict}] "${s.text}" — ${s.issue ?? 'not supported by the cited facts'}`);
    flagged.set(s.blockId, list);
  }
  const targets = blocks
    .filter((b) => flagged.has(b.id))
    .map((b) => ({ block: b, content: annotated.slice(b.start, b.end), problems: flagged.get(b.id)! }));
  if (targets.length === 0) return annotated;

  const out = await chatJSON(deps.llm, {
    model: ctx.settings.writer,
    system: writerSystem(ctx),
    user: reviseBlocksUser(ctx, annotated, targets),
    schema: PatchOut,
    temperature: 0.2,
    signal: deps.signal,
  });
  const patches = out.blocks
    .map((p) => ({ p, t: targets.find((t) => t.block.id === p.id.trim()) }))
    .filter((x): x is { p: { id: string; text: string }; t: (typeof targets)[number] } => !!x.t)
    .sort((a, b) => b.t.block.start - a.t.block.start);

  let md = annotated;
  for (const { p, t } of patches) {
    let text = p.text.trim().replace(/^\s*(#{1,6}|[-*+]|\d+[.)])\s+/, '');
    if (t.block.type !== 'paragraph' && t.block.type !== 'quote') text = text.replace(/\s*\n\s*/g, ' ');
    if (!text) {
      const end = md[t.block.lineEnd] === '\n' ? t.block.lineEnd + 1 : t.block.lineEnd;
      md = md.slice(0, t.block.lineStart) + md.slice(end);
    } else {
      md = md.slice(0, t.block.start) + text + md.slice(t.block.end);
    }
  }
  return md.replace(/\n{3,}/g, '\n\n');
}

/* --------------------------------------------------------------- loop */

interface LoopResult {
  annotated: string;
  report: Report;
  iterations: number;
}

async function improveLoop(deps: PipelineDeps, ctx: WriteContext, req: GenerateRequest, start: string, cache: Cache): Promise<LoopResult> {
  const validIds = new Set(req.facts.map((f) => f.id));
  let current = dropInvalidMarkers(start, validIds);
  let best: { annotated: string; report: Report } | null = null;
  let stale = 0;
  let i = 0;
  for (; ; i++) {
    stage(deps, 'verifying', i === 0 ? 'Fact-checking every sentence and checking every requirement' : `Re-verifying after revision ${i}`, i);
    const report = await verifyDraft(deps, {
      annotated: current,
      requirements: ctx.requirements,
      facts: req.facts,
      instructions: req.brief.instructions,
      strictness: req.brief.strictness,
      verifierModel: req.settings.verifier,
      cache,
    });
    deps.emit({ type: 'draft', annotated: current, iteration: i });
    deps.emit({ type: 'report', report, iteration: i });

    if (!best || reportScore(report) < reportScore(best.report)) {
      best = { annotated: current, report };
      stale = 0;
    } else stale++;

    if (reportIsClean(report) || i >= req.settings.maxIterations || stale >= 2) break;

    const failedReqs = report.requirements.filter((r) => r.status === 'fail').length;
    const badSentences = report.sentences.filter((s) => s.verdict === 'unsupported' || s.verdict === 'partial').length;
    const fullRewrite = failedReqs > 0 || badSentences > Math.max(8, report.sentences.length * 0.35);
    stage(
      deps,
      'revising',
      `Revision ${i + 1}/${req.settings.maxIterations}: fixing ${failedReqs} requirement issue(s) and ${badSentences} unverified sentence(s)${fullRewrite ? '' : ' (targeted)'}`,
      i + 1,
    );
    // always revise from the best version so far
    const base = best.annotated;
    const baseReport = best.report;
    current = fullRewrite ? await reviseFull(deps, ctx, base, baseReport) : await reviseBlocks(deps, ctx, base, baseReport);
    current = dropInvalidMarkers(current, validIds);
  }
  return { annotated: best!.annotated, report: best!.report, iterations: i };
}

/* ------------------------------------------------------------- finish */

async function finish(
  deps: PipelineDeps,
  ctx: WriteContext,
  req: GenerateRequest,
  loop: LoopResult,
  cache: Cache,
  applyGuard: boolean,
): Promise<VersionResult> {
  let annotated = loop.annotated;
  let report = loop.report;
  const removed: VersionResult['removed'] = [];
  const guard = req.settings.guard;
  let annotatedBeforeGuard: string | undefined;

  if (applyGuard && guard !== 'flag_only') {
    const toRemove = report.sentences.filter(
      (s) => s.verdict === 'unsupported' || (guard === 'remove_unsupported_and_partial' && s.verdict === 'partial'),
    );
    if (toRemove.length) {
      stage(deps, 'guarding', `Final guard: removing ${toRemove.length} sentence(s) that could not be verified`);
      annotatedBeforeGuard = annotated;
      annotated = removeRanges(annotated, toRemove);
      for (const s of toRemove) removed.push({ text: stripMarkers(s.text), verdict: s.verdict, issue: s.issue });
      const prior = report.requirements;
      report = await verifyDraft(deps, {
        annotated,
        requirements: ctx.requirements,
        facts: req.facts,
        instructions: req.brief.instructions,
        strictness: req.brief.strictness,
        verifierModel: req.settings.verifier,
        cache,
        reuseRequirementResults: prior,
      });
      // a requirement whose evidence was removed is no longer satisfied
      const cleanNow = prepare(stripMarkers(annotated));
      report.requirements = report.requirements.map((r) =>
        r.method === 'llm' && r.status === 'pass' && r.evidence && r.evidence !== 'WHOLE_DOCUMENT' && !containsQuote(cleanNow, r.evidence, 0.8)
          ? { ...r, status: 'fail', evidence: undefined, explanation: 'The text that satisfied this requirement was removed by the final guard because it could not be verified. Provide supporting information and refine.' }
          : r,
      );
      report.summary.requirementsPassed = report.requirements.filter((r) => r.status === 'pass').length;
      report.summary.requirementsFailed = report.requirements.length - report.summary.requirementsPassed;
      report.summary.mustFailed = report.requirements.filter((r) => r.status === 'fail' && ctx.requirements.find((x) => x.id === r.id)?.priority === 'must').length;
    }
  }

  const { clean, bibliography } = renderOutput(annotated, req.facts, req.sources, req.brief.citationStyle);
  stage(deps, 'done', 'Done');
  return {
    annotated,
    annotatedBeforeGuard,
    clean,
    bibliography,
    report,
    removed,
    iterations: loop.iterations,
    requirements: ctx.requirements,
    models: { writer: req.settings.writer, verifier: req.settings.verifier },
  };
}

/* ------------------------------------------------------------ entry points */

export async function runGenerate(deps: PipelineDeps, req: GenerateRequest): Promise<VersionResult> {
  const ctx = makeContext(req);
  stage(deps, 'drafting', `Drafting with ${req.settings.writer}`);
  const draft = await streamDraft(deps, ctx);
  const cache: Cache = new Map();
  const loop = await improveLoop(deps, ctx, req, draft, cache);
  return finish(deps, ctx, req, loop, cache, true);
}

export async function runRefine(deps: PipelineDeps, req: RefineRequest): Promise<VersionResult & { allRequirements: Requirement[] }> {
  let requirements = [...req.requirements];
  if (req.feedback.trim()) {
    stage(deps, 'requirements', 'Turning your feedback into tracked requirements');
    const res = await extractRequirements(deps, req.settings.analyzer, req.brief.docType, [{ label: 'Feedback', origin: 'feedback', text: req.feedback }], requirements);
    const maxId = requirements.reduce((m, r) => Math.max(m, Number(r.id.replace(/\D/g, '')) || 0), 0);
    numberRequirements(res.requirements, res.segments, maxId);
    requirements = requirements.map((r) => (res.supersedes.includes(r.id) ? { ...r, superseded: true } : r)).concat(res.requirements);
    deps.emit({ type: 'requirements', requirements });
  }
  const ctx = makeContext(req, requirements);
  stage(deps, 'revising', 'Applying your feedback');
  const revised = req.feedback.trim() ? await reviseFull(deps, ctx, req.annotated, null, req.feedback) : req.annotated;
  const cache: Cache = new Map();
  const loop = await improveLoop(deps, ctx, req, revised, cache);
  const result = await finish(deps, ctx, req, loop, cache, true);
  return { ...result, allRequirements: requirements };
}

/** Verify a (possibly hand-edited) draft without changing it. */
export async function runVerify(deps: PipelineDeps, req: VerifyRequest): Promise<VersionResult> {
  const ctx = makeContext(req);
  const cache: Cache = new Map();
  stage(deps, 'verifying', 'Verifying your edited draft', 0);
  const report = await verifyDraft(deps, {
    annotated: req.annotated,
    requirements: ctx.requirements,
    facts: req.facts,
    instructions: req.brief.instructions,
    strictness: req.brief.strictness,
    verifierModel: req.settings.verifier,
    cache,
  });
  deps.emit({ type: 'report', report, iteration: 0 });
  return finish(deps, ctx, req, { annotated: req.annotated, report, iterations: 0 }, cache, false);
}

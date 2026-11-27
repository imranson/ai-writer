import { z } from 'zod';

/* ------------------------------------------------------------------ enums */

export const DOC_TYPES = [
  'general',
  'cv',
  'cover_letter',
  'research_paper',
  'essay',
  'article',
  'report',
  'email',
  'personal_statement',
] as const;
export const DocTypeSchema = z.enum(DOC_TYPES);
export type DocType = z.infer<typeof DocTypeSchema>;

export const StrictnessSchema = z.enum(['strict', 'assisted']);
export type Strictness = z.infer<typeof StrictnessSchema>;

export const CITATION_STYLES = ['none', 'apa', 'ieee', 'mla', 'harvard', 'chicago'] as const;
export const CitationStyleSchema = z.enum(CITATION_STYLES);
export type CitationStyle = z.infer<typeof CitationStyleSchema>;

/** evidence = facts may be drawn from it; context = tailoring only (e.g. job ad, style sample);
 *  guidelines = contains rules the document must follow (e.g. journal author guidelines). */
export const SourceRoleSchema = z.enum(['evidence', 'context', 'guidelines']);
export type SourceRole = z.infer<typeof SourceRoleSchema>;

export const GuardModeSchema = z.enum(['remove_unsupported_and_partial', 'remove_unsupported', 'flag_only']);
export type GuardMode = z.infer<typeof GuardModeSchema>;

/* -------------------------------------------------------------- citations */

export const AuthorSchema = z.object({ given: z.string().optional(), family: z.string() });
export type Author = z.infer<typeof AuthorSchema>;

export const CitationMetaSchema = z.object({
  title: z.string().optional(),
  authors: z.array(AuthorSchema).default([]),
  year: z.number().int().optional(),
  venue: z.string().optional(),
  volume: z.string().optional(),
  issue: z.string().optional(),
  pages: z.string().optional(),
  publisher: z.string().optional(),
  doi: z.string().optional(),
  url: z.string().optional(),
  accessed: z.string().optional(),
  type: z.enum(['article', 'book', 'chapter', 'web', 'report', 'other']).optional(),
  /** crossref/openalex = metadata confirmed by a bibliographic database; fetched = page content was retrieved live. */
  verifiedBy: z.enum(['crossref', 'openalex', 'fetched', 'manual']).optional(),
});
export type CitationMeta = z.infer<typeof CitationMetaSchema>;

/* ----------------------------------------------------------------- facts */

export const RawFactSchema = z.object({
  statement: z.string(),
  quote: z.string(),
  excluded: z.boolean().optional(),
});
export type RawFact = z.infer<typeof RawFactSchema>;

export const FactSchema = z.object({
  id: z.string(), // F1..Fn
  statement: z.string(),
  quote: z.string(),
  sourceId: z.string(),
  sourceName: z.string(),
});
export type Fact = z.infer<typeof FactSchema>;

/* --------------------------------------------------------------- sources */

export const SourceSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: SourceRoleSchema,
  origin: z.enum(['paste', 'file', 'url', 'web_search', 'scholarly', 'doi', 'answers', 'job_description']),
  content: z.string(),
  citation: CitationMetaSchema.optional(),
  facts: z.array(RawFactSchema).optional(),
  factsHash: z.string().optional(),
  droppedFacts: z.number().optional(),
});
export type Source = z.infer<typeof SourceSchema>;

/* ---------------------------------------------------------- requirements */

const optInt = z.number().int().nonnegative().optional();
/** When set, the rule applies only to the text under the heading with this name. */
const section = z.string().optional();
export const CheckSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('word_count'), min: optInt, max: optInt, section }),
  z.object({ kind: z.literal('char_count'), min: optInt, max: optInt, section }),
  z.object({ kind: z.literal('include_terms'), terms: z.array(z.string()).min(1), section }),
  z.object({ kind: z.literal('exclude_terms'), terms: z.array(z.string()).min(1), section }),
  z.object({ kind: z.literal('required_headings'), headings: z.array(z.string()).min(1) }),
  z.object({ kind: z.literal('llm') }),
]);
export type Check = z.infer<typeof CheckSchema>;

export const REQ_CATEGORIES = [
  'content',
  'structure',
  'length',
  'format',
  'tone',
  'style',
  'language',
  'audience',
  'exclusion',
  'citation',
  'other',
] as const;

export const RequirementSchema = z.object({
  id: z.string(),
  text: z.string(),
  quote: z.string().default(''),
  category: z.enum(REQ_CATEGORIES).default('other'),
  priority: z.enum(['must', 'should']).default('must'),
  origin: z.enum(['instruction', 'guideline', 'feedback', 'keyword', 'manual', 'auto']).default('instruction'),
  check: CheckSchema.default({ kind: 'llm' }),
  superseded: z.boolean().optional(),
});
export type Requirement = z.infer<typeof RequirementSchema>;

export interface CoverageSegment {
  text: string;
  part: string;
  status: 'covered' | 'context' | 'auto';
  requirementIds: string[];
  reason?: string;
}

export interface Coverage {
  segments: CoverageSegment[];
  percent: number;
}

export interface Question {
  id: string;
  question: string;
  reason: string;
}

export interface KeywordMatch {
  term: string;
  supportedBy: string[]; // fact ids
}

export interface Analysis {
  requirements: Requirement[];
  instructionFacts: RawFact[];
  instructionFactsDropped: number;
  coverage: Coverage;
  droppedRequirements: { text: string; quote: string; reason: string }[];
  questions: Question[];
  keywords?: { matched: KeywordMatch[]; gaps: string[] };
  analyzedAt: string;
}

/* ---------------------------------------------------------- verification */

export type Verdict = 'supported' | 'partial' | 'unsupported' | 'no_claim' | 'general_knowledge' | 'missing';

export interface SentenceResult {
  id: string;
  blockId: string;
  start: number; // offsets into the annotated markdown
  end: number;
  text: string;
  factIds: string[];
  verdict: Verdict;
  issue?: string;
}

export interface RequirementResult {
  id: string;
  status: 'pass' | 'fail';
  method: 'rule' | 'llm';
  evidence?: string;
  explanation?: string;
}

export interface ReportSummary {
  sentences: number;
  supported: number;
  partial: number;
  unsupported: number;
  noClaim: number;
  generalKnowledge: number;
  missing: number;
  requirementsPassed: number;
  requirementsFailed: number;
  mustFailed: number;
  words: number;
}

export interface Report {
  sentences: SentenceResult[];
  requirements: RequirementResult[];
  summary: ReportSummary;
  missingPlaceholders: string[];
}

export interface Version {
  id: string;
  label: string;
  createdAt: string;
  annotated: string;
  annotatedBeforeGuard?: string;
  clean: string;
  bibliography: string[];
  report?: Report;
  removed: { text: string; verdict: Verdict; issue?: string }[];
  iterations: number;
  facts: Fact[];
  requirements: Requirement[];
  models?: { writer: string; verifier: string };
}

/* ---------------------------------------------------------- API payloads */

export const ModelSettingsSchema = z.object({
  writer: z.string().min(1),
  verifier: z.string().min(1),
  analyzer: z.string().min(1),
  maxIterations: z.number().int().min(0).max(5).default(3),
  guard: GuardModeSchema.default('remove_unsupported_and_partial'),
  writerTemperature: z.number().min(0).max(1.5).default(0.4),
});
export type ModelSettings = z.infer<typeof ModelSettingsSchema>;

export const BriefSchema = z.object({
  docType: DocTypeSchema,
  instructions: z.string().max(200_000),
  strictness: StrictnessSchema.default('strict'),
  citationStyle: CitationStyleSchema.default('none'),
});
export type Brief = z.infer<typeof BriefSchema>;

export const ContextDocSchema = z.object({ name: z.string(), content: z.string(), role: SourceRoleSchema });

export const FactsRequestSchema = z.object({
  source: z.object({ name: z.string(), content: z.string().max(3_000_000) }),
  settings: ModelSettingsSchema,
});

export const AnalyzeRequestSchema = z.object({
  brief: BriefSchema,
  guidelines: z.array(ContextDocSchema).default([]),
  jobDescription: z.string().optional(),
  sourceFacts: z.array(z.object({ sourceId: z.string(), sourceName: z.string(), facts: z.array(RawFactSchema) })),
  settings: ModelSettingsSchema,
});
export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

export const SourceMetaSchema = z.object({ id: z.string(), name: z.string(), citation: CitationMetaSchema.optional() });

export const GenerateRequestSchema = z.object({
  brief: BriefSchema,
  requirements: z.array(RequirementSchema),
  facts: z.array(FactSchema),
  contextDocs: z.array(ContextDocSchema).default([]),
  sources: z.array(SourceMetaSchema).default([]),
  settings: ModelSettingsSchema,
});
export type GenerateRequest = z.infer<typeof GenerateRequestSchema>;

export const RefineRequestSchema = GenerateRequestSchema.extend({
  annotated: z.string().min(1),
  feedback: z.string().max(50_000).default(''),
});
export type RefineRequest = z.infer<typeof RefineRequestSchema>;

export const VerifyRequestSchema = GenerateRequestSchema.extend({ annotated: z.string().min(1) });
export type VerifyRequest = z.infer<typeof VerifyRequestSchema>;

/** Server-sent events emitted by long-running pipeline endpoints. */
export type PipelineEvent =
  | { type: 'stage'; stage: string; message: string; iteration?: number }
  | { type: 'delta'; text: string }
  | { type: 'draft'; annotated: string; iteration: number }
  | { type: 'report'; report: Report; iteration: number }
  | { type: 'requirements'; requirements: Requirement[] }
  | { type: 'analysis'; analysis: Analysis }
  | { type: 'facts'; facts: RawFact[]; dropped: number }
  | { type: 'result'; version: Omit<Version, 'id' | 'label' | 'createdAt' | 'facts'> }
  | { type: 'error'; message: string };

/* ----------------------------------------------------------- utilities */

/** Deterministically assemble the global fact list (F1..Fn). Used identically by client & server. */
export function assembleFacts(
  instructionFacts: RawFact[],
  sources: { id: string; name: string; facts: RawFact[] }[],
): Fact[] {
  const out: Fact[] = [];
  let n = 0;
  const push = (f: RawFact, sourceId: string, sourceName: string) => {
    if (f.excluded) return;
    n += 1;
    out.push({ id: `F${n}`, statement: f.statement, quote: f.quote, sourceId, sourceName });
  };
  for (const f of instructionFacts) push(f, 'S0', 'Your instructions');
  for (const s of sources) for (const f of s.facts) push(f, s.id, s.name);
  return out;
}

export function hashString(s: string): string {
  // FNV-1a 32-bit, hex. Used only to detect content changes.
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0') + ':' + s.length.toString(36);
}

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  general: 'General document',
  cv: 'CV / Résumé',
  cover_letter: 'Cover letter',
  research_paper: 'Research paper',
  essay: 'Essay',
  article: 'Article / Blog post',
  report: 'Report',
  email: 'Email / Letter',
  personal_statement: 'Personal statement',
};

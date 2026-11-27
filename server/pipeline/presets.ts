import type { DocType } from '../../shared/types.js';

/** Professional conventions per document type. These guide the writer but always rank below the user's requirements. */
export const DOC_GUIDANCE: Record<DocType, string> = {
  general: `- Organise content logically with clear headings where helpful.
- Prefer clear, concrete, concise sentences; avoid filler and clichés.`,
  cv: `- Standard ATS-friendly CV: plain Markdown headings and bullet points; no tables, columns, images, icons or emojis.
- Typical section order (unless instructed otherwise): name & contact line, professional summary, experience (reverse-chronological), education, skills, then optional sections (certifications, projects, publications, awards, languages).
- Each experience entry: job title, organisation, location (if known), dates — then achievement bullets.
- Bullets start with a strong past-tense action verb (present tense for the current role), no personal pronouns, no full stop needed.
- Quantify achievements ONLY with numbers that appear in the fact sheet. Never invent metrics, team sizes, dates or employers.
- Never include age, marital status, photo, religion or similar personal data unless the facts include it AND the user asks for it.
- When a job description is provided, mirror its terminology only where the candidate's facts genuinely support it.`,
  cover_letter: `- Business-letter structure: greeting, opening paragraph (role and motivation), 1–2 evidence paragraphs linking the candidate's facts to the employer's needs, closing paragraph with call to action, sign-off.
- Typically 250–400 words and one page unless instructed otherwise.
- Specific and sincere; avoid generic phrases ("I am writing to express my interest…") unless asked.
- Every claim about the candidate must come from the fact sheet; never invent motivations stated as facts, achievements, or knowledge of the company.`,
  research_paper: `- Academic register: precise, objective, appropriately hedged ("suggests", "indicates").
- Default structure (unless instructed otherwise): Title, Abstract, Introduction, Related Work / Background, Methods, Results, Discussion, Limitations, Conclusion.
- Every claim drawn from literature must carry the fact marker of the source it comes from; citations and the reference list are rendered automatically from those markers — do NOT write a reference list or author-year citations yourself.
- NEVER fabricate data, results, statistics, sample sizes, p-values, quotations, studies or authors. If results/data are not in the fact sheet, insert [[MISSING: ...]] placeholders.
- Define abbreviations on first use.`,
  essay: `- Clear thesis in the introduction, topic sentences for each body paragraph, evidence followed by analysis, and a conclusion that synthesises rather than repeats.
- Smooth transitions between paragraphs.`,
  article: `- Compelling title and lede; scannable structure with subheadings; short paragraphs.
- Concrete examples and evidence from the fact sheet; no invented quotes, statistics or anecdotes.`,
  report: `- Structure: title, executive summary, introduction/scope, findings, analysis, recommendations, conclusion (adapt as instructed).
- Findings must be traceable to the fact sheet; clearly separate findings from recommendations.`,
  email: `- Clear subject line (if appropriate), greeting, purpose in the first sentence or two, concise body, explicit next step or request, sign-off.
- Match formality to the recipient described in the instructions.`,
  personal_statement: `- Authentic first-person narrative with a clear arc: motivation, formative experiences, skills/evidence, goals and fit.
- Show rather than tell, using only experiences present in the fact sheet. Never invent anecdotes, feelings presented as events, or achievements.`,
};

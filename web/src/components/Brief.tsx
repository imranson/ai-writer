import { CITATION_STYLES, type CitationStyle, DOC_TYPE_LABELS, DOC_TYPES, type DocType } from '../../../shared/types';
import type { Project } from '../project';

const PLACEHOLDERS: Record<DocType, string> = {
  general: 'Describe exactly what you need: purpose, audience, length, tone, structure, what to include and avoid…',
  cv: 'e.g. Write a one-page CV for a Senior Data Analyst role at a fintech. British English. Lead with a 3-line summary. Emphasise SQL, stakeholder work and my dashboard project. Leave out my retail jobs before 2015. Add your CV, LinkedIn export or notes as Evidence sources.',
  cover_letter: 'e.g. Cover letter for the Product Designer role at Acme (job ad below). Under 350 words, warm but professional, mention my accessibility work and that I can start in March.',
  research_paper:
    'e.g. Write a 4,000-word literature review on retrieval-augmented generation for clinical QA. IMRaD-style sections, APA 7, formal register, discuss limitations of each approach. Add papers as Evidence sources (upload PDFs, search scholarly databases or add DOIs).',
  essay: 'e.g. 1,500-word argumentative essay on whether cities should ban cars from centres. Use the sources provided; acknowledge counter-arguments; no first person.',
  article: 'e.g. 800-word blog post for small-business owners explaining e-invoicing rules, friendly tone, 3 subheadings, end with a checklist.',
  report: 'e.g. Quarterly report for the board summarising the attached sales data: executive summary, key findings, risks, 3 recommendations.',
  email: 'e.g. Polite email to my landlord asking to fix the heating, mention it has been broken since 3 Jan and that I reported it twice.',
  personal_statement: 'e.g. UCAS personal statement for Computer Science, max 4,000 characters, focus on my robotics club and summer internship.',
};

export function Brief({ project, onChange }: { project: Project; onChange: (fn: (p: Project) => Project) => void }) {
  const { brief } = project;
  const set = <K extends keyof Project['brief']>(k: K, v: Project['brief'][K]) => onChange((p) => ({ ...p, brief: { ...p.brief, [k]: v } }));
  const showJD = brief.docType === 'cv' || brief.docType === 'cover_letter' || brief.docType === 'personal_statement';
  const words = brief.instructions.trim() ? brief.instructions.trim().split(/\s+/).length : 0;

  return (
    <div className="stack">
      <div className="row two">
        <label>
          Document type
          <select
            value={brief.docType}
            onChange={(e) => {
              const dt = e.target.value as DocType;
              onChange((p) => ({
                ...p,
                brief: { ...p.brief, docType: dt, citationStyle: dt === 'research_paper' && p.brief.citationStyle === 'none' ? 'apa' : p.brief.citationStyle },
              }));
            }}
          >
            {DOC_TYPES.map((d) => (
              <option key={d} value={d}>
                {DOC_TYPE_LABELS[d]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Citations
          <select value={brief.citationStyle} onChange={(e) => set('citationStyle', e.target.value as CitationStyle)}>
            {CITATION_STYLES.map((s) => (
              <option key={s} value={s}>
                {s === 'none' ? 'None' : s.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label>
        <span className="label-row">
          Instructions <span className="muted">{words} words</span>
        </span>
        <textarea
          className="instructions"
          rows={13}
          value={brief.instructions}
          placeholder={PLACEHOLDERS[brief.docType]}
          onChange={(e) => set('instructions', e.target.value)}
        />
        <small className="muted">Write as much detail as you like — every clause is tracked as a requirement and verified in the final document.</small>
      </label>

      {showJD && (
        <label>
          Job description <span className="muted">(optional, used for tailoring only)</span>
          <textarea rows={6} value={project.jobDescription} placeholder="Paste the job advert…" onChange={(e) => onChange((p) => ({ ...p, jobDescription: e.target.value }))} />
          <small className="muted">Keywords are matched against your evidence — skills you don’t have are reported as gaps, never added.</small>
        </label>
      )}

      <fieldset className="choice">
        <legend>Grounding</legend>
        <label className="radio">
          <input type="radio" checked={brief.strictness === 'strict'} onChange={() => set('strictness', 'strict')} />
          <span>
            <strong>Strict</strong> — every claim must come from your sources or instructions.
          </span>
        </label>
        <label className="radio">
          <input type="radio" checked={brief.strictness === 'assisted'} onChange={() => set('strictness', 'assisted')} />
          <span>
            <strong>Assisted</strong> — also allows widely accepted general knowledge, tagged and highlighted for your review.
          </span>
        </label>
      </fieldset>
    </div>
  );
}

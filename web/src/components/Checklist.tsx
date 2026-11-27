import { useState } from 'react';
import { type Check, type Fact, REQ_CATEGORIES, type Requirement } from '../../../shared/types';
import { analysisKey, type Project } from '../project';
import { Collapsible, Empty } from './ui';

function checkLabel(c: Check): string {
  const base = kindLabel(c);
  return 'section' in c && c.section ? `${base} · ${c.section}` : base;
}

function kindLabel(c: Check): string {
  switch (c.kind) {
    case 'word_count':
      return `words ${c.min !== undefined ? `≥${c.min}` : ''}${c.min !== undefined && c.max !== undefined ? ' ' : ''}${c.max !== undefined ? `≤${c.max}` : ''}`;
    case 'char_count':
      return `chars ${c.min !== undefined ? `≥${c.min}` : ''} ${c.max !== undefined ? `≤${c.max}` : ''}`.trim();
    case 'include_terms':
      return `must contain ${c.terms.length} term${c.terms.length > 1 ? 's' : ''}`;
    case 'exclude_terms':
      return `must avoid ${c.terms.length} term${c.terms.length > 1 ? 's' : ''}`;
    case 'required_headings':
      return `${c.headings.length} heading${c.headings.length > 1 ? 's' : ''}`;
    default:
      return 'AI-reviewed';
  }
}

const ORIGIN_LABEL: Record<Requirement['origin'], string> = {
  instruction: 'instructions',
  guideline: 'guidelines',
  feedback: 'feedback',
  keyword: 'job ad',
  manual: 'added by you',
  auto: 'verbatim',
};

export function Checklist({
  project,
  facts,
  onChange,
  onSaveAnswers,
  busy,
}: {
  project: Project;
  facts: Fact[];
  onChange: (fn: (p: Project) => Project) => void;
  onSaveAnswers: () => void;
  busy: boolean;
}) {
  const a = project.analysis;
  const [newReq, setNewReq] = useState('');
  if (!a) {
    return (
      <Empty title="No checklist yet">
        Click <strong>Analyze</strong> to turn your instructions into a verifiable checklist, extract facts from your sources, and spot missing information.
      </Empty>
    );
  }
  const setReqs = (fn: (r: Requirement[]) => Requirement[]) => onChange((p) => ({ ...p, requirements: fn(p.requirements) }));
  const updateReq = (id: string, patch: Partial<Requirement>) => setReqs((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const active = project.requirements.filter((r) => !r.superseded);
  const superseded = project.requirements.filter((r) => r.superseded);
  const segs = a.coverage.segments;
  const auto = segs.filter((s) => s.status === 'auto').length;
  const ctx = segs.filter((s) => s.status === 'context').length;
  const stale = project.analysisKey !== undefined && project.analysisKey !== analysisKey(project);

  const bySource = new Map<string, Fact[]>();
  for (const f of facts) bySource.set(f.sourceName, [...(bySource.get(f.sourceName) ?? []), f]);
  const totalDropped = (a.instructionFactsDropped ?? 0) + project.sources.reduce((n, s) => n + (s.role === 'evidence' ? (s.droppedFacts ?? 0) : 0), 0);

  const toggleFact = (f: Fact) =>
    onChange((p) => {
      const flip = (list: { statement: string; quote: string; excluded?: boolean }[]) => list.map((x) => (x.statement === f.statement && x.quote === f.quote ? { ...x, excluded: !x.excluded } : x));
      if (f.sourceId === 'S0' && p.analysis) return { ...p, analysis: { ...p.analysis, instructionFacts: flip(p.analysis.instructionFacts) } };
      return { ...p, sources: p.sources.map((s) => (s.id === f.sourceId ? { ...s, facts: flip(s.facts ?? []) } : s)) };
    });
  const excludedFacts = [
    ...(a.instructionFacts ?? []).filter((x) => x.excluded).map((x) => ({ ...x, sourceId: 'S0', sourceName: 'Your instructions' })),
    ...project.sources.flatMap((s) => (s.facts ?? []).filter((x) => x.excluded).map((x) => ({ ...x, sourceId: s.id, sourceName: s.name }))),
  ];

  return (
    <div className="stack">
      {stale && <p className="notice warn">Your instructions or guidelines changed since this analysis. Run Analyze again to update the checklist.</p>}

      <section className="card">
        <div className="coverage-head">
          <div>
            <h3>Instruction coverage</h3>
            <p className="muted small">
              {segs.length} passages tracked · {segs.length - auto - ctx} mapped to requirements · {ctx} background · {auto} added verbatim
            </p>
          </div>
          <div className="meter" title="Every passage of your instructions is accounted for">
            100%
          </div>
        </div>
        <Collapsible title="See how each passage was handled">
          <ul className="segments">
            {segs.map((s, i) => (
              <li key={i} className={`seg-${s.status}`}>
                <span className="seg-text">“{s.text}”</span>
                <span className="seg-info">
                  {s.status === 'covered' && `→ ${s.requirementIds.join(', ')}`}
                  {s.status === 'context' && `background: ${s.reason}`}
                  {s.status === 'auto' && `→ ${s.requirementIds.join(', ')} (verbatim)`}
                </span>
              </li>
            ))}
          </ul>
        </Collapsible>
        {a.droppedRequirements.length > 0 && (
          <Collapsible title="Rejected as not grounded in your text" count={a.droppedRequirements.length}>
            <ul className="plain">
              {a.droppedRequirements.map((d, i) => (
                <li key={i}>
                  <span className="strike">{d.text}</span> <small className="muted">— {d.reason}</small>
                </li>
              ))}
            </ul>
          </Collapsible>
        )}
      </section>

      <section className="card">
        <h3>
          Requirements <span className="count">{active.length}</span>
        </h3>
        <p className="muted small">Each one is checked against the final document — by exact rules where possible, otherwise by an independent reviewer model that must quote its evidence.</p>
        <ul className="reqs">
          {active.map((r) => (
            <li key={r.id} className="req">
              <div className="req-top">
                <span className="rid">{r.id}</span>
                <button className={`chip ${r.priority}`} onClick={() => updateReq(r.id, { priority: r.priority === 'must' ? 'should' : 'must' })} title="Toggle priority">
                  {r.priority}
                </button>
                <select className="chip-select" value={r.category} onChange={(e) => updateReq(r.id, { category: e.target.value as Requirement['category'] })}>
                  {REQ_CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <span className={`chip ${r.check.kind === 'llm' ? 'soft' : 'rule'}`} title={r.check.kind === 'llm' ? 'Checked by reviewer model' : 'Checked by an exact rule'}>
                  {checkLabel(r.check)}
                </span>
                <span className="muted tiny">{ORIGIN_LABEL[r.origin]}</span>
                <button className="icon danger" aria-label={`Remove ${r.id}`} onClick={() => setReqs((rs) => rs.filter((x) => x.id !== r.id))}>
                  ×
                </button>
              </div>
              <textarea className="req-text" rows={Math.max(1, Math.ceil(r.text.length / 60))} value={r.text} onChange={(e) => updateReq(r.id, { text: e.target.value })} />
              {r.quote && <div className="quote">“{r.quote}”</div>}
              {(r.check.kind === 'include_terms' || r.check.kind === 'exclude_terms') && <div className="terms">{r.check.terms.map((t) => <code key={t}>{t}</code>)}</div>}
              {r.check.kind === 'required_headings' && <div className="terms">{r.check.headings.map((t) => <code key={t}>{t}</code>)}</div>}
            </li>
          ))}
        </ul>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newReq.trim()) return;
            const max = project.requirements.reduce((m, r) => Math.max(m, Number(r.id.replace(/\D/g, '')) || 0), 0);
            setReqs((rs) => [...rs, { id: `R${max + 1}`, text: newReq.trim(), quote: '', category: 'other', priority: 'must', origin: 'manual', check: { kind: 'llm' } }]);
            setNewReq('');
          }}
        >
          <input placeholder="Add a requirement…" value={newReq} onChange={(e) => setNewReq(e.target.value)} />
          <button disabled={!newReq.trim()}>Add</button>
        </form>
        {superseded.length > 0 && (
          <Collapsible title="Superseded by later feedback" count={superseded.length}>
            <ul className="plain">
              {superseded.map((r) => (
                <li key={r.id}>
                  <span className="strike">
                    {r.id}: {r.text}
                  </span>{' '}
                  <button className="link" onClick={() => updateReq(r.id, { superseded: false })}>
                    restore
                  </button>
                </li>
              ))}
            </ul>
          </Collapsible>
        )}
      </section>

      {a.questions.length > 0 && (
        <section className="card">
          <h3>Missing information</h3>
          <p className="muted small">The writer will not guess. Answer what you can — answers become evidence. Unanswered items appear as [missing] placeholders.</p>
          <ul className="questions">
            {a.questions.map((q) => (
              <li key={q.id}>
                <label>
                  <span>{q.question}</span>
                  {q.reason && <small className="muted">{q.reason}</small>}
                  <textarea rows={2} value={project.answers[q.id] ?? ''} onChange={(e) => onChange((p) => ({ ...p, answers: { ...p.answers, [q.id]: e.target.value } }))} />
                </label>
              </li>
            ))}
          </ul>
          <div className="row end">
            <button className="primary" disabled={busy || !Object.values(project.answers).some((v) => v.trim())} onClick={onSaveAnswers}>
              Save answers as evidence
            </button>
          </div>
        </section>
      )}

      {a.keywords && (a.keywords.matched.length > 0 || a.keywords.gaps.length > 0) && (
        <section className="card">
          <h3>Job-description match</h3>
          <div className="kw">
            {a.keywords.matched.map((k) => (
              <span key={k.term} className="chip ok" title={`Supported by ${k.supportedBy.join(', ')}`}>
                ✓ {k.term}
              </span>
            ))}
          </div>
          {a.keywords.gaps.length > 0 && (
            <>
              <p className="muted small">Not supported by your evidence — these will not be claimed. Add evidence if you do have them:</p>
              <div className="kw">
                {a.keywords.gaps.map((g) => (
                  <span key={g} className="chip gap">
                    {g}
                  </span>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      <section className="card">
        <h3>
          Fact sheet <span className="count">{facts.length}</span>
        </h3>
        <p className="muted small">
          The only information the writer may use. Every fact carries a verbatim quote that was confirmed to exist in its source and audited by a second model.
          {totalDropped > 0 && ` ${totalDropped} candidate facts were rejected for failing those checks.`} Exclude anything you don’t want used.
        </p>
        {[...bySource.entries()].map(([name, list]) => (
          <Collapsible key={name} title={name} count={list.length}>
            <ul className="facts">
              {list.map((f) => (
                <li key={f.id}>
                  <span className="fid">{f.id}</span>
                  <span>
                    {f.statement}
                    <span className="quote">“{f.quote}”</span>
                  </span>
                  <button className="icon" title="Exclude this fact" aria-label={`Exclude ${f.id}`} onClick={() => toggleFact(f)}>
                    ⊘
                  </button>
                </li>
              ))}
            </ul>
          </Collapsible>
        ))}
        {excludedFacts.length > 0 && (
          <Collapsible title="Excluded facts" count={excludedFacts.length}>
            <ul className="facts">
              {excludedFacts.map((f, i) => (
                <li key={i} className="excluded">
                  <span className="fid">—</span>
                  <span>{f.statement}</span>
                  <button className="link" onClick={() => toggleFact({ ...f, id: '' })}>
                    include
                  </button>
                </li>
              ))}
            </ul>
          </Collapsible>
        )}
      </section>
    </div>
  );
}

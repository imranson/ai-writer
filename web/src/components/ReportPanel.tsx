import { useState } from 'react';
import type { Fact, Report, Requirement, SentenceResult, Verdict, Version } from '../../../shared/types';
import { Collapsible, Empty } from './ui';

const VERDICT_LABEL: Record<Verdict, string> = {
  supported: 'Verified',
  partial: 'Partly supported',
  unsupported: 'Unsupported',
  no_claim: 'No factual claim',
  general_knowledge: 'General knowledge',
  missing: 'Missing info',
};

function Stat({ value, label, tone }: { value: string | number; label: string; tone?: 'ok' | 'warn' | 'bad' }) {
  return (
    <div className={`stat ${tone ?? ''}`}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

export function ReportPanel({
  version,
  report,
  facts,
  requirements,
  selected,
  selectedFact,
  onSelect,
  onFillMissing,
  busy,
}: {
  version?: Version;
  report: Report | null | undefined;
  facts: Fact[];
  requirements: Requirement[];
  selected: string | null;
  selectedFact: string | null;
  onSelect: (id: string | null) => void;
  onFillMissing: (answers: { missing: string; answer: string }[]) => void;
  busy: boolean;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  if (!report) return <Empty title="Verification report">Appears after the first draft is checked.</Empty>;

  const factMap = new Map(facts.map((f) => [f.id, f]));
  const reqMap = new Map(requirements.map((r) => [r.id, r]));
  const s = report.summary;
  const claims = s.supported + s.partial + s.unsupported + s.generalKnowledge;
  const sentence = report.sentences.find((x) => x.id === selected);
  const flagged = report.sentences.filter((x) => x.verdict === 'partial' || x.verdict === 'unsupported' || x.verdict === 'general_knowledge');
  const failed = report.requirements.filter((r) => r.status === 'fail');
  const passed = report.requirements.filter((r) => r.status === 'pass');
  const missing = [...new Set(report.missingPlaceholders)];
  const fact = selectedFact ? factMap.get(selectedFact) : undefined;

  return (
    <div className="report">
      <div className="stats">
        <Stat value={`${s.supported}/${claims}`} label="claims verified" tone={s.partial + s.unsupported === 0 ? 'ok' : 'warn'} />
        <Stat value={`${s.requirementsPassed}/${s.requirementsPassed + s.requirementsFailed}`} label="requirements met" tone={s.requirementsFailed === 0 ? 'ok' : s.mustFailed ? 'bad' : 'warn'} />
        <Stat value={s.words} label="words" />
        {version && version.removed.length > 0 && <Stat value={version.removed.length} label="removed by guard" tone="warn" />}
        {missing.length > 0 && <Stat value={missing.length} label="missing info" tone="warn" />}
      </div>

      {(sentence || fact) && (
        <section className="card selected">
          {sentence && <SentenceDetail s={sentence} factMap={factMap} />}
          {!sentence && fact && <FactDetail f={fact} />}
          <button className="small" onClick={() => onSelect(null)}>
            Close
          </button>
        </section>
      )}

      {missing.length > 0 && (
        <section className="card">
          <h3>Missing information</h3>
          <p className="muted small">The writer left placeholders instead of guessing. Answer to fill them.</p>
          {missing.map((m) => (
            <label key={m} className="missing-q">
              <span>{m}</span>
              <input value={answers[m] ?? ''} onChange={(e) => setAnswers((a) => ({ ...a, [m]: e.target.value }))} />
            </label>
          ))}
          <div className="row end">
            <button
              className="primary"
              disabled={busy || !Object.values(answers).some((v) => v.trim())}
              onClick={() => onFillMissing(Object.entries(answers).filter(([, v]) => v.trim()).map(([missing, answer]) => ({ missing, answer })))}
            >
              Fill &amp; refine
            </button>
          </div>
        </section>
      )}

      <section className="card">
        <h3>
          Requirements {failed.length > 0 ? <span className="count bad">{failed.length} unmet</span> : <span className="count ok">all met</span>}
        </h3>
        <ul className="req-results">
          {failed.map((r) => (
            <li key={r.id} className="fail">
              <span className="mark">✗</span>
              <div>
                <strong>{r.id}</strong> {reqMap.get(r.id)?.text}
                <small>{r.explanation}</small>
              </div>
            </li>
          ))}
        </ul>
        <Collapsible title="Met" count={passed.length} defaultOpen={failed.length === 0 && passed.length <= 12}>
          <ul className="req-results">
            {passed.map((r) => (
              <li key={r.id} className="pass">
                <span className="mark">✓</span>
                <div>
                  <strong>{r.id}</strong> {reqMap.get(r.id)?.text}
                  {r.evidence && r.evidence !== 'WHOLE_DOCUMENT' && <small className="evidence">{r.method === 'rule' ? r.evidence : `“${r.evidence}”`}</small>}
                  {r.evidence === 'WHOLE_DOCUMENT' && <small className="evidence">Holds across the whole document</small>}
                </div>
              </li>
            ))}
          </ul>
        </Collapsible>
      </section>

      <section className="card">
        <h3>
          Claims {flagged.length > 0 ? <span className="count warn">{flagged.length} flagged</span> : <span className="count ok">all verified</span>}
        </h3>
        <p className="muted small">Click any sentence in the document to see its evidence.</p>
        <ul className="flagged">
          {flagged.map((x) => (
            <li key={x.id}>
              <button className={`flag v-${x.verdict}`} onClick={() => onSelect(x.id)}>
                <span className="badge">{VERDICT_LABEL[x.verdict]}</span>
                <span>{x.text.replace(/\s*\[(F\d+(?:\s*[,;]\s*F\d+)*|GK)\]/g, '')}</span>
                {x.issue && <small>{x.issue}</small>}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {version && version.removed.length > 0 && (
        <section className="card">
          <Collapsible title="Removed by the final guard" count={version.removed.length}>
            <p className="muted small">These sentences could not be verified after all revision rounds, so they were removed. Add evidence and refine to bring them back.</p>
            <ul className="removed">
              {version.removed.map((r, i) => (
                <li key={i}>
                  <span className="strike">{r.text}</span>
                  {r.issue && <small>{r.issue}</small>}
                </li>
              ))}
            </ul>
          </Collapsible>
        </section>
      )}
    </div>
  );
}

function SentenceDetail({ s, factMap }: { s: SentenceResult; factMap: Map<string, Fact> }) {
  return (
    <>
      <span className={`badge v-${s.verdict}`}>{VERDICT_LABEL[s.verdict]}</span>
      <p className="sentence">{s.text.replace(/\s*\[(F\d+(?:\s*[,;]\s*F\d+)*|GK)\]/g, '')}</p>
      {s.issue && <p className="issue">{s.issue}</p>}
      {s.factIds.length > 0 ? (
        <ul className="evidence-list">
          {s.factIds.map((id) => {
            const f = factMap.get(id);
            return f ? (
              <li key={id}>
                <FactDetail f={f} />
              </li>
            ) : (
              <li key={id}>{id}: unknown fact</li>
            );
          })}
        </ul>
      ) : (
        <p className="muted small">No evidence cited.</p>
      )}
    </>
  );
}

function FactDetail({ f }: { f: Fact }) {
  return (
    <div className="fact-detail">
      <div>
        <span className="fid">{f.id}</span> {f.statement}
      </div>
      <blockquote>“{f.quote}”</blockquote>
      <small className="muted">Source: {f.sourceName}</small>
    </div>
  );
}

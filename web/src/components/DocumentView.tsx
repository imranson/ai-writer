import { useMemo, useState } from 'react';
import type { Report, Version } from '../../../shared/types';
import { renderAnnotated, renderInline, renderMarkdown } from '../render';
import { Empty } from './ui';

export type ViewMode = 'review' | 'clean' | 'edit';

export function DocumentView({
  version,
  liveText,
  liveDraft,
  liveReport,
  running,
  mode,
  selected,
  showUnguarded,
  onSelect,
  onSaveEdit,
}: {
  version?: Version;
  liveText: string;
  liveDraft: string | null;
  liveReport: Report | null;
  running: boolean;
  mode: ViewMode;
  selected: string | null;
  showUnguarded: boolean;
  onSelect: (sentenceId: string | null, factId?: string) => void;
  onSaveEdit: (annotated: string) => void;
}) {
  const annotated = running ? (liveDraft ?? (liveText || version?.annotated)) : showUnguarded && version?.annotatedBeforeGuard ? version.annotatedBeforeGuard : version?.annotated;
  const report = running ? liveReport : showUnguarded ? null : version?.report;

  const html = useMemo(() => {
    if (!annotated) return '';
    if (mode === 'clean' && version && !running) return renderMarkdown(version.clean);
    const sentences = running ? (liveDraft !== null ? (liveReport?.sentences ?? []) : []) : (report?.sentences ?? []);
    return renderAnnotated(annotated, sentences);
  }, [annotated, report, liveReport, mode, version, running, liveDraft]);

  if (!annotated) {
    return (
      <div className="doc-empty">
        <Empty title="Your document will appear here">
          1. Write detailed instructions. 2. Add sources. 3. Analyze to build the checklist. 4. Write — every sentence is fact-checked against your sources and every requirement is verified.
        </Empty>
      </div>
    );
  }

  if (mode === 'edit' && version && !running) return <Editor key={version.id} initial={version.annotated} onSave={onSaveEdit} />;

  return (
    <article
      className={`doc ${mode === 'review' ? 'review' : 'clean'} ${running && !liveDraft ? 'streaming' : ''}`}
      onClick={(e) => {
        const t = e.target as HTMLElement;
        const fm = t.closest('[data-f]') as HTMLElement | null;
        const sent = t.closest('[data-sid]') as HTMLElement | null;
        onSelect(sent?.dataset.sid ?? null, fm?.dataset.f);
      }}
    >
      <style>{selected ? `.doc [data-sid="${selected}"]{outline:2px solid var(--accent);outline-offset:2px;border-radius:3px}` : ''}</style>
      <div dangerouslySetInnerHTML={{ __html: html }} />
      {mode === 'clean' && version && version.bibliography.length > 0 && (
        <section className="bibliography">
          <h2>References</h2>
          <ol className={version.bibliography[0]?.startsWith('[') ? 'numbered' : ''}>
            {version.bibliography.map((b, i) => (
              <li key={i} dangerouslySetInnerHTML={{ __html: renderInline(b.replace(/^\[\d+\]\s*/, '')) }} />
            ))}
          </ol>
        </section>
      )}
    </article>
  );
}

function Editor({ initial, onSave }: { initial: string; onSave: (s: string) => void }) {
  const [text, setText] = useState(initial);
  return (
    <div className="editor">
      <p className="muted small">
        Edit the annotated Markdown. Keep fact markers like <code>[F3]</code> on sentences that state facts — “Save &amp; verify” re-checks every sentence and requirement.
      </p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck />
      <div className="row end">
        <button onClick={() => setText(initial)} disabled={text === initial}>
          Revert
        </button>
        <button className="primary" onClick={() => onSave(text)} disabled={text === initial}>
          Save &amp; verify
        </button>
      </div>
    </div>
  );
}

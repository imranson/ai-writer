import { useEffect, useMemo, useRef, useState } from 'react';
import { countWords } from '../../../shared/outline';
import type { Doc, Version } from '../store';
import { mapSelection, markPlaceholders, relativeTime, renderMarkdown } from '../text';
import { Icon } from './Icon';
import { Menu } from './Menu';

export interface Busy {
  task: string;
  label: string;
  thinking: string;
  started: boolean;
  progress?: string;
}

export interface Sel {
  start: number;
  end: number;
}

export interface LastRun {
  seconds?: number;
  outputTokens?: number;
  truncated?: boolean;
  model: string;
}

export type ExportKind = 'copy-md' | 'copy-rich' | 'md' | 'docx' | 'print';

interface Props {
  doc: Doc;
  busy: Busy | null;
  lastRun: LastRun | null;
  targetWords: number;
  view: 'preview' | 'edit';
  setView: (v: 'preview' | 'edit') => void;
  selection: Sel | null;
  setSelection: (s: Sel | null) => void;
  onChange: (fn: (d: Doc) => Doc) => void;
  onRevise: (instruction: string, label: string) => void;
  onContinue: () => void;
  onStop: () => void;
  onExport: (kind: ExportKind) => void;
  onRestore: (v: Version) => void;
}

const QUICK: { label: string; instruction: string }[] = [
  { label: 'Improve', instruction: 'Improve the writing: clarity, flow, word choice and impact. Keep the meaning and do not add new facts.' },
  { label: 'Shorter', instruction: 'Make it about 30% shorter while keeping all the key information.' },
  { label: 'Longer', instruction: 'Expand it by about 30% with more depth and detail, using only information from the brief and reference material. Use placeholders for anything missing.' },
  { label: 'More formal', instruction: 'Make the tone more formal and professional.' },
  { label: 'More casual', instruction: 'Make the tone warmer and more conversational.' },
  { label: 'Simplify', instruction: 'Rewrite in plain language for a general reader: short sentences and common words, keeping the meaning.' },
  { label: 'Fix grammar', instruction: 'Correct spelling, grammar and punctuation only. Change nothing else.' },
];

export function DocumentPanel(p: Props) {
  const { doc, busy, view, selection } = p;
  const [instruction, setInstruction] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const html = useMemo(() => markPlaceholders(renderMarkdown(doc.content)), [doc.content]);
  const words = useMemo(() => countWords(doc.content), [doc.content]);
  const selWords = selection ? countWords(doc.content.slice(selection.start, selection.end)) : 0;

  // Follow the text as it streams in, unless the user scrolls up.
  useEffect(() => {
    if (busy) stick.current = true;
  }, [busy?.label]);
  useEffect(() => {
    const el = scroller.current;
    if (busy && stick.current && el && !selection) el.scrollTop = el.scrollHeight;
  }, [doc.content, busy, selection]);

  function applyCustom() {
    const text = instruction.trim();
    if (!text) return;
    p.onRevise(text, text.length > 40 ? `${text.slice(0, 40)}…` : text);
    setInstruction('');
  }

  const hasContent = doc.content.trim().length > 0;

  return (
    <div className="docpanel">
      <div className="doc-toolbar">
        <input
          className="doc-title"
          value={doc.title}
          onChange={(e) => p.onChange((d) => ({ ...d, title: e.target.value, titleEdited: true }))}
          aria-label="Document title"
        />
        <div className="toolbar-right">
          <div className="segmented sm" role="tablist">
            <button role="tab" aria-selected={view === 'preview'} className={view === 'preview' ? 'on' : ''} onClick={() => p.setView('preview')} title="Preview">
              <Icon name="eye" /> <span className="hide-sm">Preview</span>
            </button>
            <button role="tab" aria-selected={view === 'edit'} className={view === 'edit' ? 'on' : ''} onClick={() => p.setView('edit')} title="Edit Markdown">
              <Icon name="pen" /> <span className="hide-sm">Edit</span>
            </button>
          </div>
          <Menu
            label={<Icon name="history" />}
            title="Versions"
            disabled={!doc.versions.length || !!busy}
            items={doc.versions.map((v) => ({
              label: v.label,
              hint: `${relativeTime(v.at)} · ${countWords(v.content).toLocaleString()} words`,
              onSelect: () => p.onRestore(v),
            }))}
            header="Restore an earlier version"
          />
          <Menu
            label={
              <>
                <Icon name="download" /> <span className="hide-sm">Export</span>
              </>
            }
            title="Export"
            disabled={!hasContent || !!busy}
            items={[
              { label: 'Copy formatted text', hint: 'Paste into Word, Google Docs, email', onSelect: () => p.onExport('copy-rich') },
              { label: 'Copy Markdown', onSelect: () => p.onExport('copy-md') },
              { label: 'Download Word (.docx)', onSelect: () => p.onExport('docx') },
              { label: 'Download Markdown (.md)', onSelect: () => p.onExport('md') },
              { label: 'Print / Save as PDF', onSelect: () => p.onExport('print') },
            ]}
          />
        </div>
      </div>

      {busy && (
        <div className="statusbar" role="status">
          <span className="spinner" />
          <span className="status-label">
            {busy.label}
            {!busy.started && <span className="muted"> · {busy.thinking ? 'thinking…' : 'waiting for the model…'}</span>}
            {busy.progress && <span className="muted"> · {busy.progress}</span>}
          </span>
          <button className="btn ghost sm" onClick={p.onStop}>
            <Icon name="stop" /> Stop
          </button>
        </div>
      )}

      <div
        className="doc-scroll"
        ref={scroller}
        onWheel={(e) => {
          if (e.deltaY < 0) stick.current = false;
        }}
      >
        {busy && !busy.started && busy.thinking && (
          <div className="thinking">
            <div className="thinking-label">Reasoning</div>
            <div className="thinking-text">{busy.thinking.slice(-600)}</div>
          </div>
        )}
        {!hasContent && !busy ? (
          <div className="empty">
            <div className="empty-mark">
              <Icon name="pen" size={28} />
            </div>
            <h3>Your document will appear here</h3>
            <ul>
              <li>Fill in the brief on the left and press <b>Write</b>.</li>
              <li>Facts come only from your brief and reference material. Missing details appear as <mark className="ph">[placeholders]</mark>.</li>
              <li>Select any passage to rewrite just that part, or use the quick actions below.</li>
            </ul>
          </div>
        ) : view === 'edit' ? (
          <textarea
            className="editor"
            value={doc.content}
            readOnly={!!busy}
            spellCheck
            onChange={(e) => p.onChange((d) => ({ ...d, content: e.target.value }))}
            onSelect={(e) => {
              const t = e.currentTarget;
              p.setSelection(t.selectionEnd > t.selectionStart ? { start: t.selectionStart, end: t.selectionEnd } : null);
            }}
          />
        ) : !hasContent ? null : (
          <article
            className={`paper${busy?.started ? ' streaming' : ''}`}
            dangerouslySetInnerHTML={{ __html: html }}
            onMouseUp={() => {
              if (busy) return;
              const text = window.getSelection()?.toString() ?? '';
              p.setSelection(text.trim() ? mapSelection(doc.content, text) : null);
            }}
          />
        )}
      </div>

      <div className="refine">
        <div className="refine-meta">
          <span className="muted small">
            {words.toLocaleString()} / ~{p.targetWords.toLocaleString()} words
            {p.lastRun && !busy && (
              <>
                {' · '}
                {p.lastRun.model}
                {p.lastRun.seconds ? ` · ${p.lastRun.seconds}s` : ''}
              </>
            )}
          </span>
          {p.lastRun?.truncated && !busy && (
            <button className="btn warn sm" onClick={p.onContinue}>
              Output was cut off. Continue writing
            </button>
          )}
          {selection && (
            <span className="sel-chip">
              Editing selection: {selWords} {selWords === 1 ? 'word' : 'words'}
              <button className="icon-btn" title="Clear selection" onClick={() => p.setSelection(null)}>
                <Icon name="x" size={12} />
              </button>
            </span>
          )}
        </div>
        <div className="chips">
          {QUICK.map((q) => (
            <button key={q.label} className="chip" disabled={!hasContent || !!busy} onClick={() => p.onRevise(q.instruction, q.label)}>
              {q.label}
            </button>
          ))}
          {!selection && (
            <button className="chip" disabled={!hasContent || !!busy} onClick={p.onContinue}>
              Continue
            </button>
          )}
        </div>
        <form
          className="ask"
          onSubmit={(e) => {
            e.preventDefault();
            applyCustom();
          }}
        >
          <input
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder={selection ? 'How should the selected passage change?' : 'Ask for a change, e.g. "Add a section on limitations" or "Translate into French"'}
            disabled={!hasContent || !!busy}
            maxLength={8000}
          />
          <button className="btn primary" disabled={!hasContent || !!busy || !instruction.trim()}>
            <Icon name="arrow" />
          </button>
        </form>
      </div>
    </div>
  );
}

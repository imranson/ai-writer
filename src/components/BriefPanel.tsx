import { ChevronDown, ChevronRight, FilePenLine, Info, Minus, Plus, Sparkles, WandSparkles, X } from 'lucide-react';
import { useState } from 'react';
import type { WritingMode } from '../lib/types';
import { FORMATS, STYLES } from '../lib/config';

interface BriefPanelProps {
  open: boolean;
  mode: WritingMode;
  prompt: string;
  sourceDraft: string;
  showSource: boolean;
  format: string;
  style: string;
  customStyle: string;
  pageLimit: number;
  generating: boolean;
  canGenerate: boolean;
  hasDocument: boolean;
  onClose: () => void;
  onMode: (mode: WritingMode) => void;
  onPrompt: (value: string) => void;
  onSourceDraft: (value: string) => void;
  onShowSource: (value: boolean) => void;
  onFormat: (value: string) => void;
  onStyle: (value: string) => void;
  onCustomStyle: (value: string) => void;
  onPageLimit: (value: number) => void;
  onGenerate: () => void;
}

export function BriefPanel(props: BriefPanelProps) {
  const { open, mode, prompt, sourceDraft, showSource, format, style, customStyle, pageLimit, generating, hasDocument } = props;
  const [editingPageLimit, setEditingPageLimit] = useState<string | null>(null);
  return <aside className={`brief-panel ${open ? 'brief-panel--open' : ''}`}>
    <div className="brief-heading"><div><WandSparkles size={18} /><h2>Writing assistant</h2></div><button className="icon-button panel-close" onClick={props.onClose} aria-label="Close writing assistant"><X size={18} /></button></div>
    <div className="brief-scroll">
      <div className="mode-switch" role="tablist" aria-label="Writing mode">
        <button role="tab" aria-selected={mode === 'create'} className={mode === 'create' ? 'active' : ''} onClick={() => props.onMode('create')}><Sparkles size={14} /> Start fresh</button>
        <button role="tab" aria-selected={mode === 'refine'} className={mode === 'refine' ? 'active' : ''} onClick={() => props.onMode('refine')}><FilePenLine size={14} /> Refine draft</button>
      </div>
      <p className="mode-description">{mode === 'create' ? 'Bring your idea. We’ll help shape the rest.' : 'Keep your voice. Make every sentence stronger.'}</p>

      <div className="field-group brief-field">
        <div className="field-label"><label htmlFor="writing-brief">{mode === 'create' ? 'What would you like to write?' : 'How should we refine it?'}</label><span className="label-hint">Be specific</span></div>
        <div className="textarea-wrap">
          <textarea id="writing-brief" value={prompt} onChange={(event) => props.onPrompt(event.target.value)} maxLength={20000} placeholder={mode === 'create' ? 'Describe your topic, audience, and the outcome you have in mind…' : 'e.g. Make the argument clearer, tighten the introduction, and keep my original tone…'} />
          <span className="character-count">{prompt.length.toLocaleString()} / 20k</span>
        </div>
        <p className="field-help"><Info size={12} /> A little context goes a long way.</p>
      </div>

      {mode === 'refine' && <div className="source-draft-section">
        {hasDocument && <button className="source-toggle" aria-expanded={showSource} onClick={() => props.onShowSource(!showSource)}><ChevronRight size={14} className={showSource ? 'rotated' : ''} /> Use a different source draft <span>Optional</span></button>}
        {(showSource || !hasDocument) && <textarea className="source-textarea" aria-label="Source draft" value={sourceDraft} maxLength={100000} onChange={(event) => props.onSourceDraft(event.target.value)} placeholder="Paste the draft you’d like to improve here…" />}
        {hasDocument && (!showSource || !sourceDraft.trim()) && <p className="current-source-note"><FilePenLine size={12} /> Your current document will be used as the draft.</p>}
      </div>}

      <div className="panel-divider" />
      <div className="field-group">
        <div className="field-label"><label htmlFor="document-format">Document type</label></div>
        <div className="select-wrap"><select id="document-format" value={format} onChange={(event) => props.onFormat(event.target.value)}>{FORMATS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><ChevronDown size={15} /></div>
        <p className="field-help format-description">{FORMATS.find((item) => item.id === format)?.description}</p>
      </div>

      <div className="field-group style-field">
        <div className="field-label"><label>Visual style</label><span className="label-hint">Make it yours</span></div>
        <div className="style-options">
          {STYLES.map((item) => <button key={item.id} className={`style-option ${style === item.id ? 'selected' : ''}`} onClick={() => props.onStyle(item.id)} title={item.description} aria-pressed={style === item.id}>
            <span className={`style-preview style-preview--${item.id}`} style={{ '--swatch': item.swatch } as React.CSSProperties}><i /><b>Aa</b><em /><em /></span>
            <span>{item.name}</span>
          </button>)}
        </div>
        <input className="custom-style-input" value={customStyle} maxLength={3000} onChange={(event) => props.onCustomStyle(event.target.value)} placeholder="Add a colour, font, or design detail…" aria-label="Additional visual style instructions" />
      </div>

      <div className="field-group page-limit-field">
        <div className="field-label"><label htmlFor="page-limit">Maximum pages</label><span className="label-hint">A4</span></div>
        <div className="page-limit-control">
          <button aria-label="Decrease page limit" disabled={pageLimit <= 1} onClick={() => props.onPageLimit(pageLimit - 1)}><Minus size={15} /></button>
          <input id="page-limit" type="number" min="1" max="30" value={editingPageLimit ?? pageLimit}
            onChange={(event) => {
              const { value, valueAsNumber } = event.currentTarget;
              setEditingPageLimit(value);
              if (Number.isFinite(valueAsNumber)) {
                props.onPageLimit(Math.min(30, Math.max(1, Math.round(valueAsNumber))));
              }
            }}
            onBlur={() => setEditingPageLimit(null)} />
          <span>pages</span>
          <button aria-label="Increase page limit" disabled={pageLimit >= 30} onClick={() => props.onPageLimit(pageLimit + 1)}><Plus size={15} /></button>
        </div>
        <p className="field-help">Up to approximately {(pageLimit * 450).toLocaleString()} words</p>
      </div>
    </div>
    <div className="generate-section">
      <button className="generate-button" onClick={props.onGenerate} disabled={generating || !props.canGenerate}>
        {generating ? <><span className="spinner" /> {mode === 'create' ? 'Writing your document…' : 'Refining your draft…'}</> : <><Sparkles size={17} /> {mode === 'create' ? 'Create document' : 'Refine document'} <kbd>⌘ ↵</kbd></>}
      </button>
      <p><span className="tiny-sparkle">✦</span> Thoughtfully written. Completely editable.</p>
    </div>
  </aside>;
}

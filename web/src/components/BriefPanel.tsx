import { useEffect, useRef, useState } from 'react';
import { CATEGORIES, FORMATS, type FieldDef, getFormat, LANGUAGES, targetWords, TONES } from '../../../shared/formats';
import { LIMITS } from '../../../shared/limits';
import type { Brief, Reference } from '../../../shared/types';
import { api } from '../api';
import type { Doc } from '../store';
import { Icon } from './Icon';

interface Props {
  doc: Doc;
  busy: boolean;
  /** True while an outline is being generated: keep it in view. */
  outlining: boolean;
  onChange: (fn: (d: Doc) => Doc) => void;
  onPrimary: () => void;
  onOutline: () => void;
  onError: (msg: string) => void;
}

export function BriefPanel({ doc, busy, outlining, onChange, onPrimary, onOutline, onError }: Props) {
  const format = getFormat(doc.brief.formatId);
  const { brief } = doc;
  const [uploading, setUploading] = useState(0);
  const [openRef, setOpenRef] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const outlineRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (outlining) outlineRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [outlining]);

  const setBrief = (patch: Partial<Brief>) => onChange((d) => ({ ...d, brief: { ...d.brief, ...patch } }));
  const setField = (id: string, value: string) => onChange((d) => ({ ...d, brief: { ...d.brief, fields: { ...d.brief.fields, [id]: value } } }));
  const setRefs = (fn: (r: Reference[]) => Reference[]) => onChange((d) => ({ ...d, brief: { ...d.brief, references: fn(d.brief.references) } }));

  function changeFormat(id: string) {
    const next = getFormat(id);
    onChange((d) => {
      const fields = { ...d.brief.fields };
      for (const f of next.fields) if (f.kind === 'select' && f.options && !f.options.includes(fields[f.id])) fields[f.id] = f.options[0];
      return { ...d, useOutline: Boolean(next.outlineFirst), brief: { ...d.brief, formatId: id, fields, tone: next.defaultTone } };
    });
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    for (const file of Array.from(files)) {
      setUploading((n) => n + 1);
      try {
        const { name, text } = await api.extract(file);
        setRefs((r) => [...r, { name, text: text.slice(0, LIMITS.referenceChars) }]);
        if (text.length > LIMITS.referenceChars) onError(`"${name}" was trimmed to ${LIMITS.referenceChars.toLocaleString()} characters.`);
      } catch (err) {
        onError(`${file.name}: ${(err as Error).message}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (fileInput.current) fileInput.current.value = '';
  }

  const words = targetWords(format, brief.length.preset, brief.length.words);
  const refChars = brief.references.reduce((n, r) => n + r.text.length, 0);
  const hasOutline = doc.useOutline && doc.outline.trim().length > 0;
  const primaryLabel = doc.useOutline && !hasOutline ? 'Create outline' : hasOutline ? 'Write from outline' : doc.content.trim() ? 'Rewrite' : 'Write';

  return (
    <div
      className="brief"
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !busy) {
          e.preventDefault();
          onPrimary();
        }
      }}
    >
      <div className="brief-scroll">
        <div className="format-switch">
          <span className="glyph">{format.glyph}</span>
          <select value={format.id} onChange={(e) => changeFormat(e.target.value)} aria-label="Document format">
            {CATEGORIES.map((cat) => (
              <optgroup key={cat} label={cat}>
                {FORMATS.filter((f) => f.category === cat).map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>

        <fieldset className="group">
          <legend>Brief</legend>
          {format.fields.map((f) => (
            <Field key={`${format.id}.${f.id}`} def={f} value={brief.fields[f.id] ?? ''} onChange={(v) => setField(f.id, v)} />
          ))}
        </fieldset>

        <fieldset className="group">
          <legend>Style</legend>
          <div className="row2">
            <label className="field">
              <span>Tone</span>
              <select value={brief.tone} onChange={(e) => setBrief({ tone: e.target.value })}>
                {[...new Set([brief.tone, ...TONES])].filter(Boolean).map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Language</span>
              <input list="languages" value={brief.language} onChange={(e) => setBrief({ language: e.target.value })} />
              <datalist id="languages">
                {LANGUAGES.map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>
            </label>
          </div>
          <div className="field">
            <span>Length</span>
            <div className="segmented" role="radiogroup" aria-label="Length">
              {(['short', 'medium', 'long', 'custom'] as const).map((p, i) => (
                <button
                  key={p}
                  role="radio"
                  aria-checked={brief.length.preset === p}
                  className={brief.length.preset === p ? 'on' : ''}
                  onClick={() => setBrief({ length: { preset: p, words: p === 'custom' ? (brief.length.words ?? words) : undefined } })}
                >
                  <span className="cap">{p}</span>
                  {p !== 'custom' && <span className="sub">~{format.lengths[i].toLocaleString()}</span>}
                </button>
              ))}
            </div>
            {brief.length.preset === 'custom' && (
              <div className="inline-input">
                <input
                  type="number"
                  min={10}
                  max={30000}
                  step={50}
                  value={brief.length.words ?? words}
                  onChange={(e) => setBrief({ length: { preset: 'custom', words: Math.max(10, Math.min(30000, Number(e.target.value) || 10)) } })}
                />
                <span className="muted">words</span>
              </div>
            )}
          </div>
          <label className="field">
            <span>Audience (optional)</span>
            <input value={brief.audience} placeholder="e.g. Hiring managers in fintech" onChange={(e) => setBrief({ audience: e.target.value })} />
          </label>
        </fieldset>

        <fieldset className="group">
          <legend>
            Reference material <span className="muted small">{refChars ? `${Math.round(refChars / 1000)}k chars` : ''}</span>
          </legend>
          <p className="hint">Old CVs, job adverts, notes, papers, data. The writer uses facts only from your brief and these, and cites only these.</p>
          {brief.references.map((r, i) => (
            <div key={i} className="ref">
              <div className="ref-head">
                <Icon name="file" />
                <input className="ref-name" value={r.name} onChange={(e) => setRefs((rs) => rs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label="Reference name" />
                <span className="muted small">{r.text.length.toLocaleString()} chars</span>
                <button className="icon-btn" title={openRef === i ? 'Collapse' : 'Edit text'} onClick={() => setOpenRef(openRef === i ? null : i)}>
                  <Icon name={openRef === i ? 'chevron' : 'pen'} />
                </button>
                <button className="icon-btn" title="Remove" onClick={() => setRefs((rs) => rs.filter((_, j) => j !== i))}>
                  <Icon name="x" />
                </button>
              </div>
              {openRef === i && (
                <textarea rows={8} value={r.text} onChange={(e) => setRefs((rs) => rs.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
              )}
            </div>
          ))}
          <div className="ref-actions">
            <button className="btn ghost sm" onClick={() => fileInput.current?.click()} disabled={uploading > 0}>
              <Icon name="upload" /> {uploading ? 'Reading…' : 'Upload files'}
            </button>
            <button
              className="btn ghost sm"
              onClick={() => {
                setRefs((r) => [...r, { name: `Notes ${r.length + 1}`, text: '' }]);
                setOpenRef(brief.references.length);
              }}
            >
              <Icon name="clipboard" /> Paste text
            </button>
            <input ref={fileInput} type="file" multiple hidden accept=".pdf,.docx,.txt,.md,.markdown,.html,.htm,.csv,.tsv,.json,.tex,.bib,.rst" onChange={(e) => upload(e.target.files)} />
          </div>
        </fieldset>

        <fieldset className="group">
          <legend>Extra instructions</legend>
          <textarea
            rows={3}
            value={brief.instructions}
            placeholder="Anything else: must-include points, words to avoid, structure, house style…"
            onChange={(e) => setBrief({ instructions: e.target.value })}
          />
        </fieldset>

        <fieldset className="group">
          <label className="check">
            <input type="checkbox" checked={doc.useOutline} onChange={(e) => onChange((d) => ({ ...d, useOutline: e.target.checked }))} />
            <span>
              Plan with an outline first
              <span className="hint block">Review and edit the structure before writing. Long documents are then written section by section.</span>
            </span>
          </label>
          {doc.useOutline && (doc.outline || busy) && (
            <div className="outline-box" ref={outlineRef}>
              <div className="outline-head">
                <span>Outline</span>
                <button className="btn ghost sm" onClick={onOutline} disabled={busy}>
                  <Icon name="sparkle" /> Regenerate
                </button>
              </div>
              <textarea className="mono" rows={12} value={doc.outline} onChange={(e) => onChange((d) => ({ ...d, outline: e.target.value }))} placeholder="The outline appears here…" />
            </div>
          )}
        </fieldset>
      </div>

      <div className="brief-foot">
        <button className="btn primary block" onClick={onPrimary} disabled={busy}>
          <Icon name={doc.useOutline && !hasOutline ? 'list' : 'sparkle'} /> {primaryLabel}
        </button>
        <span className="muted small kbd-hint">~{words.toLocaleString()} words · ⌘/Ctrl + Enter</span>
      </div>
    </div>
  );
}

function Field({ def, value, onChange }: { def: FieldDef; value: string; onChange: (v: string) => void }) {
  return (
    <label className={`field${def.primary ? ' primary' : ''}`}>
      <span>{def.label}</span>
      {def.kind === 'select' ? (
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {(def.options ?? []).map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      ) : def.kind === 'textarea' ? (
        <textarea rows={def.rows ?? 3} value={value} placeholder={def.placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input value={value} placeholder={def.placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
      {def.help && <small className="hint">{def.help}</small>}
    </label>
  );
}

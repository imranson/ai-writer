import { Check, ChevronDown, Code2, Download, FileCode2, FileText, MoreHorizontal, Palette, Printer, Share2 } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import type { EditorView, WriterDocument } from '../lib/types';

interface EditorProps {
  document: WriterDocument;
  view: EditorView;
  saved: boolean;
  generating: boolean;
  exportOpen: boolean;
  onView: (view: EditorView) => void;
  onChange: (html: string) => void;
  onCssChange: (css: string) => void;
  onTitleChange: (title: string) => void;
  onExportOpen: (open: boolean) => void;
  onExportPdf: () => void;
  onExportHtml: () => void;
  onShare: () => void;
  onOpenBrief: () => void;
  onMenu: () => void;
}

export function Editor(props: EditorProps) {
  const { document, view, saved, generating } = props;
  const editableRef = useRef<HTMLDivElement>(null);
  const words = countWords(document.html);
  const pages = Math.max(1, Math.ceil(words / 450));

  useLayoutEffect(() => {
    if (view === 'write' && editableRef.current && editableRef.current.innerHTML !== document.html) {
      editableRef.current.innerHTML = document.html;
    }
  }, [document.id, document.html, view]);

  return <section className="editor-shell">
    <header className="topbar">
      <div className="topbar-breadcrumb"><button className="mobile-brand" onClick={props.onMenu} aria-label="Open navigation"><span>f</span></button><span>My workspace</span><span className="breadcrumb-slash">/</span><strong>{document.title || 'Untitled document'}</strong></div>
      <div className="topbar-actions">
        <span className={`save-status ${saved ? '' : 'save-error'}`}>{saved ? <Check size={13} /> : null}{saved ? 'Saved' : 'Couldn’t save'}</span>
        <button className="share-button" onClick={props.onShare}><Share2 size={15} /><span>Share</span></button>
        <div className="export-control">
          <button className="export-main" onClick={props.onExportPdf}><Download size={15} /> Export PDF</button>
          <button className="export-arrow" aria-expanded={props.exportOpen} aria-label="More export options" onClick={(event) => { event.stopPropagation(); props.onExportOpen(!props.exportOpen); }}><ChevronDown size={14} /></button>
          {props.exportOpen && <div className="export-menu"><button onClick={props.onExportPdf}><Printer size={15} /><span><strong>Export as PDF</strong><small>Print-ready A4 document</small></span></button><button onClick={props.onExportHtml}><FileCode2 size={15} /><span><strong>Download HTML</strong><small>Editable source with CSS</small></span></button><button className="mobile-share" onClick={() => { props.onExportOpen(false); props.onShare(); }}><Share2 size={15} /><span><strong>Share</strong></span></button></div>}
        </div>
        <button className="icon-button more-button" aria-label="Document options" onClick={props.onMenu}><MoreHorizontal size={18} /></button>
      </div>
    </header>

    <div className="editor-toolbar">
      <div className="view-tabs" role="tablist" aria-label="Document source view">
        <button role="tab" aria-selected={view === 'write'} className={view === 'write' ? 'active' : ''} onClick={() => props.onView('write')}><FileText size={14} /> Document</button>
        <button role="tab" aria-selected={view === 'html'} className={view === 'html' ? 'active' : ''} onClick={() => props.onView('html')}><Code2 size={14} /> HTML</button>
        <button role="tab" aria-selected={view === 'css'} className={view === 'css' ? 'active' : ''} onClick={() => props.onView('css')}><Palette size={14} /> CSS</button>
      </div>
      <div className="document-metrics"><span>{words.toLocaleString()} words</span><i /><span>{pages} {pages === 1 ? 'page' : 'pages'} <small>est.</small></span><i /><span className="a4-label">A4</span></div>
      <button className="mobile-assistant-button" onClick={props.onOpenBrief}><Palette size={15} /> Brief</button>
    </div>

    <div className="editor-body">
      <div className={`editor-canvas ${view !== 'write' ? 'source-mode' : ''}`}>
        {view === 'write' ? <div className="paper-wrap">
          <div className="paper-heading"><input aria-label="Document title" value={document.title} onChange={(event) => props.onTitleChange(event.target.value)} placeholder="Untitled document" /><span>{new Date(document.updatedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}</span></div>
          <style>{document.css}</style>
          <div className="paper">
            <div key={document.id} ref={editableRef} className="document" contentEditable={!generating} suppressContentEditableWarning spellCheck onInput={(event) => props.onChange(event.currentTarget.innerHTML)} aria-label="Editable document content" />
          </div>
          <div className="paper-footer"><span>{document.title || 'Untitled document'}</span></div>
        </div> : <div className="source-editor-wrap">
          <div className="source-editor-heading"><div>{view === 'html' ? <Code2 size={17} /> : <Palette size={17} />}<strong>{view === 'html' ? 'Document HTML' : 'Document styles'}</strong></div><span>{view === 'html' ? 'Semantic, editable markup' : 'Scoped to your document'}</span></div>
          {view === 'html' ? <textarea className="source-editor" aria-label="HTML source" spellCheck={false} value={document.html} onChange={(event) => props.onChange(event.target.value)} /> : <textarea className="source-editor" aria-label="CSS source" spellCheck={false} value={document.css} onChange={(event) => props.onCssChange(event.target.value)} />}
          <div className="source-status"><span><span className="status-dot" /> Live source</span><span>{view === 'html' ? 'HTML5' : 'CSS3'} · UTF-8</span></div>
        </div>}
      </div>
      {generating && <div className="generating-overlay"><div className="generating-card"><span className="generating-symbol">✦</span><h3>Giving your ideas a little form.</h3><p>Drafting, structuring, and styling your document…</p><div className="generation-progress"><i /></div></div></div>}
    </div>
  </section>;
}

function countWords(html: string) {
  const text = html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&[a-z]+;/g, ' ');
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

import { useMemo, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { Icon } from './icons.tsx';
import { titleOf, type DocumentRecord } from './documents.ts';

export function Preview({ doc, busy, onEdit }: {doc: DocumentRecord; busy: boolean; onEdit: (draft: string) => void}) {
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState('');
  const words = doc.draft.trim().split(/\s+/u).filter(Boolean).length;
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(doc.draft, {async:false}), {
    ALLOWED_TAGS: ['p','h1','h2','h3','h4','h5','h6','strong','em','ul','ol','li','blockquote','br','hr','table','thead','tbody','td','th','tr','pre','code','del','a'],
    ALLOWED_ATTR: ['href','title']
  }), [doc.draft]);
  function download() {
    const url = URL.createObjectURL(new Blob([doc.draft], {type:'text/markdown;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = (titleOf(doc).replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 65) || 'draft') + '.md';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function copy() {
    try { await navigator.clipboard.writeText(doc.draft); setNotice('Copied'); }
    catch { setNotice('Copy unavailable. Use Download.'); }
  }
  return <section className="panel preview">
    <div className="panel-heading"><span className="heading-icon"><Icon name="page"/></span><h2>Draft preview</h2>
      <span className="word-count">{words} {words === 1 ? 'word' : 'words'}</span></div>
    {!doc.draft && !editing ? <div className="empty-preview">
      <div className={'paper-stack' + (busy ? ' working' : '')} aria-hidden="true"><div className="sheet"><div className="paper-rule"/><div className="paper-line"/><div className="paper-line"/><div className="paper-line shorter"/><div className="paper-line"/><div className="paper-line shorter"/></div><span className="seal"><Icon name="feather" size={24}/></span></div>
      <h3>{busy ? 'Writing your draft…' : 'Your draft starts here'}</h3>
      <p>{busy ? 'Ollama Cloud is working from your brief.' : 'Fill in your writing brief and generate a draft to see it on the page.'}</p>
    </div> : editing ? <textarea className="draft-editor" aria-label="Edit draft in Markdown" disabled={busy} value={doc.draft} onChange={e => onEdit(e.target.value)}/> :
      <article className="rendered" dangerouslySetInnerHTML={{__html: html}}/>}
    <div className="preview-footer"><button type="button" className="text-button" disabled={busy} onClick={()=>setEditing(!editing)}><Icon name={editing?'eye':'edit'} size={15}/>{editing?'Preview':'Edit draft'}</button>
      <div className="actions"><span className="feedback" role="status">{notice}</span><button className="icon-button" onClick={copy} disabled={!doc.draft} title="Copy draft" aria-label="Copy draft"><Icon name="copy" size={16}/></button><button className="icon-button" onClick={download} disabled={!doc.draft} title="Download Markdown" aria-label="Download Markdown"><Icon name="download" size={17}/></button></div></div>
  </section>;
}

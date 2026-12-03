import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { formats, tones, lengths, type ModelSettings, type Tone, type Length } from '../shared/writing.ts';
import { newDocument, saveDocument, listDocuments, titleOf, type DocumentRecord } from './documents.ts';
import { Icon, type IconName } from './icons.tsx';
import { Preview } from './Preview.tsx';
import './style.css';

type View = 'desk' | 'documents' | 'formats';
const navigation: {id: View; label: string; icon: IconName}[] = [
  {id:'desk',label:'Writing desk',icon:'desk'}, {id:'documents',label:'My documents',icon:'files'}, {id:'formats',label:'Format library',icon:'book'}
];
function Select({children, icon, ...props}: React.SelectHTMLAttributes<HTMLSelectElement> & {icon?: IconName; children:ReactNode}) {
  return <span className={'select-wrap' + (icon?' with-icon':'')}>{icon && <Icon name={icon} size={16}/>}<select {...props}>{children}</select><Icon name="down" size={14}/></span>;
}
function loadDocuments() { try { return listDocuments(); } catch { return []; } }

function App() {
  const [docs,setDocs] = useState(loadDocuments);
  const [doc,setDoc] = useState<DocumentRecord>(() => docs[0] ?? newDocument());
  const [view,setView] = useState<View>('desk');
  const [menu,setMenu] = useState(false);
  const [notes,setNotes] = useState(Boolean(doc.notes));
  const [settings,setSettings] = useState<ModelSettings | null>(null);
  const [model,setModel] = useState('');
  const [password,setPassword] = useState('');
  const [unlock,setUnlock] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [saveError,setSaveError] = useState(false);
  const [previous,setPrevious] = useState('');
  const [settingsError,setSettingsError] = useState(false);
  const request = useRef<AbortController | null>(null);
  async function loadSettings() {
    try {
      const res = await fetch('/api/settings');
      if (!res.ok) throw new Error();
      const config: ModelSettings = await res.json();
      setSettings(config); setModel(config.defaultModel); setSettingsError(false);
    } catch { setSettingsError(true); }
  }
  useEffect(() => { void loadSettings(); return () => request.current?.abort(); }, []);
  useEffect(() => {
    const refresh = () => setDocs(loadDocuments());
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  function update(changes: Partial<DocumentRecord>) {
    const next = {...doc, ...changes, updated: Date.now()};
    setDoc(next);
    if (next.brief || next.draft || next.notes || docs.some(d=>d.id===next.id)) {
      try { saveDocument(next); setSaveError(false); } catch { setSaveError(true); }
      setDocs(old=>[next,...old.filter(d=>d.id!==next.id)]);
    }
  }
  function openDocument(next: DocumentRecord) {
    request.current?.abort(); request.current = null; setBusy(false);
    setDoc(next); setView('desk'); setMenu(false); setNotes(Boolean(next.notes)); setPrevious(''); setError(''); setUnlock(false);
  }
  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || request.current) return;
    if (settings.requiresPassword && !password) { setUnlock(true); return; }
    const controller = new AbortController();
    request.current = controller; setBusy(true); setError('');
    try {
      const {brief,format,tone,length,notes} = doc;
      const result = await fetch('/api/draft', { method:'POST', headers:{'Content-Type':'application/json', ...(password ? {'X-Workspace-Password':password}: {})},
        body:JSON.stringify({brief,format,tone,length,notes,model}), signal:controller.signal });
      const data = await result.json();
      if (!result.ok) {
        if(result.status===401) setUnlock(true);
        throw new Error(data.error || 'Generation failed. Try again.');
      }
      if (request.current === controller) {
        setPrevious(doc.draft); update({draft:data.draft}); setUnlock(false);
      }
    } catch (err) { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Generation failed.'); }
    finally { if (request.current===controller) { request.current=null; setBusy(false); } }
  }
  const heading = navigation.find(i=>i.id===view)!.label;
  function navigate(next:View) { setView(next); setMenu(false); }
  return <div className="studio">
    {menu && <button aria-label="Close navigation" className="scrim" onClick={()=>setMenu(false)}/>}
    <aside className={'sidebar' + (menu?' open':'')}>
      <div className="brand"><span className="brand-mark"><Icon name="feather" size={27}/></span><span>Folio<span className="brand-dot">.</span></span></div>
      <div className="side-body"><div className="small-label">Workspace</div>
        <nav>{navigation.map(n=><button key={n.id} onClick={()=>navigate(n.id)} className={'nav-item '+(view===n.id?'selected':'')} aria-current={view===n.id?'page':undefined}><Icon name={n.icon}/>{n.label}</button>)}</nav>
        <div className="recents"><div className="small-label">Recent documents</div>
          {docs.slice(0,5).map(d=><button className="recent" onClick={()=>openDocument(d)} key={d.id}><Icon name="page" size={15}/><span>{titleOf(d)}</span></button>)}
          {!docs.length && <p>Your drafts will appear here.</p>}</div>
      </div>
      <div className="provider"><span className="cloud-mark"><Icon name="cloud" size={20}/></span><div><strong>Ollama Cloud</strong><small>Model provider</small></div></div>
    </aside>
    <main><header className="topbar"><div className="crumb"><button className="mobile-menu icon-button" aria-label="Open navigation" onClick={()=>setMenu(true)}><Icon name="menu"/></button><span>Workspace</span><Icon name="right" size={13}/><strong>{heading}</strong></div><button className="secondary new-button" onClick={()=>openDocument(newDocument())}><Icon name="plus" size={16}/>New document</button></header>
      <div className="content"><div className="masthead"><div><h1>{heading}</h1><p>{view==='desk'?'Turn your ideas into a first draft.':view==='formats'?'Choose a starting point for your writing brief.':'Open a document saved in this browser.'}</p></div><img src="/desk-engraving.jpg" alt="" /></div>
      {view==='desk' ? <div className="work-grid"><section className="panel brief"><div className="panel-heading"><span className="heading-icon"><Icon name="sliders"/></span><h2>Writing brief</h2></div>
        <form onSubmit={generate}><fieldset disabled={busy}>
          <label>Document format<Select icon="page" value={doc.format} onChange={e=>update({format:e.target.value})}>{formats.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</Select></label>
          <label>What would you like to write?<textarea required maxLength={12000} value={doc.brief} onChange={e=>update({brief:e.target.value})} placeholder="Describe your topic, audience, and what you want your document to achieve…" rows={5}/></label>
          <div className="pair"><label>Tone<Select value={doc.tone} onChange={e=>update({tone:e.target.value as Tone})}>{tones.map(t=><option key={t}>{t}</option>)}</Select></label>
          <label>Length<Select value={doc.length} onChange={e=>update({length:e.target.value as Length})}>{lengths.map(t=><option key={t}>{t}</option>)}</Select></label></div>
          <button type="button" className="notes-toggle" aria-expanded={notes} onClick={()=>setNotes(!notes)}><Icon name="paperclip" size={16}/>Reference notes <span>Optional</span><Icon name={notes?'down':'plus'} size={15}/></button>
          {notes && <textarea className="note-input" aria-label="Reference notes" maxLength={30000} placeholder="Paste source excerpts, citations, or background details…" value={doc.notes} onChange={e=>update({notes:e.target.value})} rows={4}/>}
          {unlock && <label>Workspace password<input type="password" autoFocus autoComplete="current-password" value={password} required onChange={e=>setPassword(e.target.value)}/></label>}
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        {settingsError && <p className="error" role="alert">Model settings could not load. <button type="button" onClick={loadSettings}>Retry</button></p>}
        {settings && !settings.configured && <p className="error">Add OLLAMA_API_KEY to the server environment to enable generation.</p>}
        <div className="generate-row">{busy ? <button type="button" className="primary" onClick={()=>request.current?.abort()}>Cancel generation</button> :
        <button type="submit" className="primary" disabled={!settings?.configured}><Icon name="spark" size={18}/>{doc.draft?'Regenerate draft':'Generate draft'}</button>}</div>
        {previous && <button type="button" className="restore" disabled={busy} onClick={()=>{update({draft:previous});setPrevious('');}}>Restore previous draft</button>}
        </form></section>
        <Preview key={doc.id} doc={doc} busy={busy} onEdit={draft=>update({draft})}/>
      </div> : view==='formats' ? <div className="library">{formats.map(f=><button key={f.id} onClick={()=>{update({format:f.id});navigate('desk');}} disabled={busy}><Icon name="book"/><h2>{f.label}</h2><p>{f.description}</p></button>)}</div> :
      <section className="panel documents">{docs.length ? docs.map(d=><button className="doc-row" key={d.id} onClick={()=>openDocument(d)}><Icon name="page"/><span><strong>{titleOf(d)}</strong><small>{formats.find(f=>f.id===d.format)?.label} · {new Date(d.updated).toLocaleDateString()}</small></span><Icon name="right" size={16}/></button>) : <div className="docs-empty"><Icon name="files" size={32}/><h2>No documents yet</h2><p>Start a writing brief to save your first document.</p><button className="secondary" onClick={()=>navigate('desk')}>Open writing desk</button></div>}</section>}
      <footer className="desk-footer"><label className="model"><Icon name="cloud" size={16}/><span>Model</span><Select aria-label="Ollama Cloud model" disabled={busy || !settings} value={model} onChange={e=>setModel(e.target.value)}>{!settings && <option value="">Loading…</option>}{settings?.models.map(m=><option key={m}>{m}</option>)}</Select></label>
        <span className={saveError?'error':''}><Icon name={saveError?'page':'lock'} size={13}/>{saveError?'Browser storage unavailable':'Documents saved on this device'}</span></footer>
      </div></main></div>;
}
createRoot(document.getElementById('root')!).render(<App/>);

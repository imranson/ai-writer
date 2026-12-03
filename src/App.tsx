import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, FileText, Plus, Search, Settings2, Trash2, X } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { BriefPanel } from './components/BriefPanel';
import { Editor } from './components/Editor';
import { DEFAULT_MODEL, DEFAULT_PAGE_LIMIT, FORMATS } from './lib/config';
import { sampleDocument } from './lib/sample';
import type { EditorView, GenerateResponse, WriterDocument, WritingMode } from './lib/types';

const STORAGE_KEY = 'forme.documents.v1';
const MODEL_KEY = 'forme.model';
const blankCss = `.document { font-family: Georgia, 'Times New Roman', serif; color: #292824; background: #fffefb; line-height: 1.7; }
.document h1 { font-size: 2.6rem; line-height: 1.12; font-weight: 400; letter-spacing: -0.03em; margin: 0 0 1.5rem; }
.document h2 { font-size: 1.4rem; margin-top: 2rem; }
.document p, .document li { font-size: 1rem; line-height: 1.8; }
@media print { .document { background: white; } }`;

function loadDocuments(): WriterDocument[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const documents = JSON.parse(saved) as WriterDocument[];
      if (Array.isArray(documents) && documents.length) return documents;
    }
  } catch { /* Start with the welcome document if local storage is unavailable. */ }
  return [sampleDocument];
}

function createDocument(format = 'general', title = 'Untitled document'): WriterDocument {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), title, html: '<h1>Untitled document</h1><p><br></p>', css: blankCss, format, style: 'editorial', brief: '', pageLimit: DEFAULT_PAGE_LIMIT, createdAt: now, updatedAt: now };
}

function plainText(html: string) {
  const element = window.document.createElement('div');
  element.innerHTML = html;
  return element.textContent || '';
}

export default function App() {
  const [documents, setDocuments] = useState<WriterDocument[]>(loadDocuments);
  const [activeId, setActiveId] = useState(() => loadDocuments()[0]?.id || 'welcome');
  const [view, setView] = useState<EditorView>('write');
  const [mode, setMode] = useState<WritingMode>('create');
  const [prompt, setPrompt] = useState(sampleDocument.brief);
  const [sourceDraft, setSourceDraft] = useState('');
  const [showSource, setShowSource] = useState(false);
  const [customStyle, setCustomStyle] = useState('');
  const [generating, setGenerating] = useState(false);
  const [saved, setSaved] = useState(true);
  const [revision, setRevision] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [briefOpen, setBriefOpen] = useState(false);
  const [modal, setModal] = useState<'documents' | 'templates' | 'settings' | null>(null);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);
  const [model, setModel] = useState(() => localStorage.getItem(MODEL_KEY) || DEFAULT_MODEL);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeDocument = useMemo(() => documents.find((document) => document.id === activeId) || documents[0], [documents, activeId]);

  const notify = useCallback((message: string, kind: 'success' | 'error' = 'success') => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, kind });
    toastTimer.current = setTimeout(() => setToast(null), kind === 'error' ? 7000 : 4200);
  }, []);

  useEffect(() => {
    setSaved(false);
    const timeout = setTimeout(() => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(documents)); setSaved(true); }
      catch { setSaved(false); }
    }, 550);
    return () => clearTimeout(timeout);
  }, [documents]);

  const updateDocument = useCallback((updates: Partial<WriterDocument>) => {
    setDocuments((current) => current.map((document) => document.id === activeId ? { ...document, ...updates, updatedAt: new Date().toISOString() } : document));
  }, [activeId]);

  const selectDocument = (id: string) => {
    const selected = documents.find((document) => document.id === id);
    if (!selected) return;
    setActiveId(id);
    setPrompt(selected.brief);
    setView('write');
    setRevision((value) => value + 1);
    setSidebarOpen(false);
    setModal(null);
  };

  const newDocument = (format = 'general', brief = '') => {
    const document = createDocument(format);
    setDocuments((current) => [document, ...current]);
    setActiveId(document.id);
    setPrompt(brief);
    setMode('create');
    setView('write');
    setSourceDraft('');
    setRevision((value) => value + 1);
    setModal(null);
    setSidebarOpen(false);
    if (brief) setTimeout(() => window.document.getElementById('writing-brief')?.focus(), 100);
  };

  const generate = useCallback(async () => {
    if (!activeDocument || prompt.trim().length < 3 || generating) return;
    setGenerating(true);
    setBriefOpen(false);
    try {
      const response = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt, mode, sourceDraft: sourceDraft || undefined,
          currentDocument: mode === 'refine' ? { title: activeDocument.title, html: activeDocument.html, css: activeDocument.css } : undefined,
          format: activeDocument.format, style: activeDocument.style, customStyle: customStyle || undefined,
          pageLimit: activeDocument.pageLimit, model: model.trim() || DEFAULT_MODEL,
        }),
      });
      const data = await response.json() as GenerateResponse & { error?: string };
      if (!response.ok) throw new Error(data.error || 'Unable to generate your document.');
      updateDocument({ title: data.title, html: data.html, css: data.css, brief: prompt });
      setRevision((value) => value + 1);
      setView('write');
      setSourceDraft('');
      notify(data.summary || 'Your new draft is ready.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Something went wrong. Please try again.', 'error');
    } finally { setGenerating(false); }
  }, [activeDocument, prompt, mode, sourceDraft, customStyle, model, generating, updateDocument, notify]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); void generate(); }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'n') { event.preventDefault(); newDocument(); }
      if ((event.metaKey || event.ctrlKey) && event.key === ',') { event.preventDefault(); setModal('settings'); }
      if (event.key === 'Escape') { setModal(null); setExportOpen(false); setSidebarOpen(false); setBriefOpen(false); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [generate]);

  const exportPdf = () => {
    if (!activeDocument) return;
    setExportOpen(false);
    const frame = window.document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
    window.document.body.appendChild(frame);
    const frameDocument = frame.contentDocument;
    if (!frameDocument) return;
    frameDocument.open();
    frameDocument.write(`<!doctype html><html><head><title>${escapeHtml(activeDocument.title)}</title><style>@page{size:A4;margin:20mm}*{box-sizing:border-box}body{margin:0}.document{max-width:none!important}${activeDocument.css}</style></head><body><div class="document">${activeDocument.html}</div></body></html>`);
    frameDocument.close();
    setTimeout(() => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 1000);
    }, 250);
    notify('Print dialog opened — choose “Save as PDF” to export.');
  };

  const exportHtml = () => {
    if (!activeDocument) return;
    const html = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>${escapeHtml(activeDocument.title)}</title>\n<style>\nbody { max-width: 794px; margin: 40px auto; padding: 0 24px; }\n@page { size: A4; margin: 20mm; }\n${activeDocument.css}\n</style>\n</head>\n<body>\n<div class="document">${activeDocument.html}</div>\n</body>\n</html>`;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const link = window.document.createElement('a');
    link.href = url;
    link.download = `${activeDocument.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'document'}.html`;
    link.click();
    URL.revokeObjectURL(url);
    setExportOpen(false);
    notify('Editable HTML downloaded.');
  };

  const share = async () => {
    if (!activeDocument) return;
    const text = `${activeDocument.title}\n\n${plainText(activeDocument.html)}`;
    try {
      if (navigator.share) await navigator.share({ title: activeDocument.title, text });
      else { await navigator.clipboard.writeText(text); notify('Document copied to clipboard — ready to share.'); }
    } catch (error) { if ((error as Error).name !== 'AbortError') notify('Could not share automatically. You can download the HTML instead.', 'error'); }
  };

  const deleteDocument = (id: string) => {
    if (documents.length === 1) { notify('Keep at least one document in your workspace.', 'error'); return; }
    const remaining = documents.filter((document) => document.id !== id);
    setDocuments(remaining);
    if (activeId === id) selectDocument(remaining[0].id);
  };

  if (!activeDocument) return null;
  const filteredDocuments = documents.filter((document) => document.title.toLowerCase().includes(search.toLowerCase()));

  return <div className="app-shell" onClick={() => exportOpen && setExportOpen(false)}>
    <Sidebar documents={documents} activeId={activeDocument.id} open={sidebarOpen} onSelect={selectDocument} onNew={() => newDocument()} onDocuments={() => setModal('documents')} onTemplates={() => setModal('templates')} onSettings={() => setModal('settings')} />
    {(sidebarOpen || briefOpen) && <button className="drawer-backdrop" aria-label="Close panel" onClick={() => { setSidebarOpen(false); setBriefOpen(false); }} />}
    <Editor document={activeDocument} view={view} saved={saved} generating={generating} exportOpen={exportOpen} revision={revision} onView={setView} onChange={(html) => updateDocument({ html })} onCssChange={(css) => updateDocument({ css })} onTitleChange={(title) => updateDocument({ title })} onExportOpen={setExportOpen} onExportPdf={exportPdf} onExportHtml={exportHtml} onShare={() => void share()} onOpenBrief={() => setBriefOpen(true)} onMenu={() => setSidebarOpen(true)} />
    <BriefPanel open={briefOpen} mode={mode} prompt={prompt} sourceDraft={sourceDraft} showSource={showSource} format={activeDocument.format} style={activeDocument.style} customStyle={customStyle} pageLimit={activeDocument.pageLimit} generating={generating} hasDocument={countWords(activeDocument.html) > 3} onClose={() => setBriefOpen(false)} onMode={setMode} onPrompt={setPrompt} onSourceDraft={setSourceDraft} onShowSource={setShowSource} onFormat={(format) => updateDocument({ format })} onStyle={(style) => updateDocument({ style })} onCustomStyle={setCustomStyle} onPageLimit={(pageLimit) => updateDocument({ pageLimit })} onGenerate={() => void generate()} />

    {modal && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null); }}>
      <div className={`modal ${modal === 'templates' ? 'template-modal' : ''}`} role="dialog" aria-modal="true" aria-label={modal === 'documents' ? 'My documents' : modal === 'templates' ? 'Writing templates' : 'Preferences'}>
        <div className="modal-header"><div><span className="modal-kicker">{modal === 'templates' ? 'A LITTLE INSPIRATION' : 'YOUR WORKSPACE'}</span><h2>{modal === 'documents' ? 'My documents' : modal === 'templates' ? 'Start with a little direction.' : 'Preferences'}</h2></div><button className="icon-button" onClick={() => setModal(null)} aria-label="Close"><X size={20} /></button></div>
        {modal === 'documents' && <>
          <div className="document-search"><Search size={16} /><input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search your documents…" /></div>
          <div className="document-list">{filteredDocuments.map((document) => <div className="document-list-row" key={document.id}><button className="document-list-open" onClick={() => selectDocument(document.id)}><span className="document-list-icon"><FileText size={19} /></span><span><strong>{document.title}</strong><small>{FORMATS.find((item) => item.id === document.format)?.name} · Edited {new Date(document.updatedAt).toLocaleDateString()}</small></span></button><button className="icon-button" aria-label={`Delete ${document.title}`} onClick={() => deleteDocument(document.id)}><Trash2 size={16} /></button></div>)}</div>
          <button className="modal-primary" onClick={() => newDocument()}><Plus size={16} /> New document</button>
        </>}
        {modal === 'templates' && <>
          <p className="modal-intro">The same flexible studio, with a useful starting point for whatever you’re writing.</p>
          <div className="template-grid">{FORMATS.filter((format) => format.id !== 'general').map((format, index) => <button className="template-card" key={format.id} onClick={() => newDocument(format.id, templateBrief(format.id))}><span className={`template-art template-art--${index % 4}`}><i /><b>{format.id === 'cv' ? 'CV' : format.id === 'research' ? '∴' : 'Aa'}</b><em /><em /><em /></span><span className="template-card-copy"><strong>{format.name}</strong><small>{format.description}</small><span>Use template <ArrowRight size={13} /></span></span></button>)}</div>
        </>}
        {modal === 'settings' && <div className="settings-content">
          <div className="settings-icon"><Settings2 size={24} /></div>
          <label htmlFor="model-name">Ollama Cloud model</label><p>Choose any model available to your Ollama Cloud account.</p>
          <input id="model-name" value={model} onChange={(event) => setModel(event.target.value)} placeholder={DEFAULT_MODEL} />
          <div className="settings-note"><strong>Your environment, your key.</strong><p>Add <code>OLLAMA_API_KEY</code> on the server. Your key is never sent to the browser or stored in a document.</p></div>
          <button className="modal-primary" onClick={() => { localStorage.setItem(MODEL_KEY, model); setModal(null); notify('Model preference saved.'); }}><Check size={16} /> Save preferences</button>
        </div>}
      </div>
    </div>}
    {toast && <div className={`toast toast--${toast.kind}`} role="status">{toast.kind === 'success' ? <Check size={17} /> : <span>!</span>}<p>{toast.message}</p><button onClick={() => setToast(null)} aria-label="Dismiss"><X size={15} /></button></div>}
  </div>;
}

function countWords(html: string) { return plainText(html).trim().split(/\s+/).filter(Boolean).length; }
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[character] || character); }
function templateBrief(format: string) {
  const prompts: Record<string, string> = {
    article: 'Write an engaging article about [topic] for [audience]. Open with a strong hook, develop three key ideas, and end with a useful takeaway.',
    research: 'Write a research paper about [topic] for an academic audience. Include an abstract, clear research question, structured discussion, and areas for further research. Use only the sources I provide.',
    cv: 'Create a professional CV for a [role] with experience in [field]. Use concise achievement-led bullet points and clear placeholders for my personal details and work history.',
    report: 'Create a business report about [topic] for [audience]. Include an executive summary, key findings, implications, and clear recommendations.',
    proposal: 'Write a persuasive proposal for [project] addressed to [audience]. Explain the challenge, proposed approach, expected value, timeline, and next steps.',
    essay: 'Write a thoughtful essay arguing [position] about [topic]. Develop a clear thesis with connected reasoning and a nuanced conclusion.',
    letter: 'Write a tailored cover letter for a [role] at [organisation]. Keep it sincere and concise, with placeholders for my relevant experience and achievements.',
  };
  return prompts[format] || '';
}

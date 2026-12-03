import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, FileText, Plus, Search, Settings2, Trash2, X } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { BriefPanel } from './components/BriefPanel';
import { Editor } from './components/Editor';
import { DEFAULT_MODEL, DEFAULT_PAGE_LIMIT, FORMATS } from './lib/config';
import { sampleDocument } from './lib/sample';
import { preparePrint } from './lib/print';
import type { EditorView, GenerateResponse, WriterDocument, WritingMode } from './lib/types';

const STORAGE_KEY = 'forme.documents.v1';
const ACTIVE_KEY = 'forme.activeDocument';
const MODEL_KEY = 'forme.model';
const blankHtml = '<h1>Untitled document</h1><p><br></p>';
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
  return { id: crypto.randomUUID(), title, html: blankHtml, css: blankCss, format, style: 'editorial', brief: '', pageLimit: DEFAULT_PAGE_LIMIT, createdAt: now, updatedAt: now };
}

function readPreference(key: string) {
  try { return localStorage.getItem(key) || ''; }
  catch { return ''; }
}

function plainText(html: string) {
  const element = window.document.createElement('template');
  element.innerHTML = html;
  element.content.querySelectorAll('script, style').forEach((node) => node.remove());
  element.content.querySelectorAll('br').forEach((node) => node.replaceWith('\n'));
  element.content.querySelectorAll('h1, h2, h3, h4, p, li, blockquote, td, th, div').forEach((node) => node.append('\n'));
  return (element.content.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

export default function App() {
  const [documents, setDocuments] = useState<WriterDocument[]>(loadDocuments);
  const [activeId, setActiveId] = useState(() => readPreference(ACTIVE_KEY) || documents[0].id);
  const [view, setView] = useState<EditorView>('write');
  const [showSource, setShowSource] = useState(() => Boolean(documents.find((document) => document.id === activeId)?.sourceDraft));
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [saved, setSaved] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [briefOpen, setBriefOpen] = useState(false);
  const [modal, setModal] = useState<'documents' | 'templates' | 'settings' | null>(null);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);
  const [model, setModel] = useState(() => readPreference(MODEL_KEY));
  const [serverModel, setServerModel] = useState(DEFAULT_MODEL);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeDocument = useMemo(() => documents.find((document) => document.id === activeId) || documents[0], [documents, activeId]);
  const mode: WritingMode = activeDocument.mode ?? 'create';
  const hasDocument = Boolean(activeDocument.html !== blankHtml && plainText(activeDocument.html));
  const sourceDraft = activeDocument.sourceDraft ?? '';
  const useSourceDraft = mode === 'refine' && (showSource || !hasDocument) && Boolean(sourceDraft.trim());
  const canGenerate = activeDocument.brief.trim().length >= 3 && (mode === 'create' || hasDocument || useSourceDraft);

  const notify = useCallback((message: string, kind: 'success' | 'error' = 'success') => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, kind });
    toastTimer.current = setTimeout(() => setToast(null), kind === 'error' ? 7000 : 4200);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(documents));
      setSaved(true);
    } catch { setSaved(false); }
  }, [documents]);

  useEffect(() => {
    try { localStorage.setItem(ACTIVE_KEY, activeDocument.id); }
    catch { /* The document save indicator handles storage failures. */ }
  }, [activeDocument.id]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/health', { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((status) => {
        if (typeof status?.model === 'string') setServerModel(status.model);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const updateDocument = useCallback((updates: Partial<WriterDocument>) => {
    setDocuments((current) => current.map((document) => document.id === activeDocument.id ? { ...document, ...updates, updatedAt: new Date().toISOString() } : document));
  }, [activeDocument.id]);

  const selectDocument = (id: string) => {
    const selected = documents.find((document) => document.id === id);
    if (!selected) return;
    setActiveId(id);
    setShowSource(Boolean(selected.sourceDraft));
    setView('write');
    setSidebarOpen(false);
    setModal(null);
  };

  const newDocument = (format = 'general', brief = '') => {
    const document = { ...createDocument(format), brief };
    setDocuments((current) => [document, ...current]);
    setActiveId(document.id);
    setView('write');
    setShowSource(false);
    setModal(null);
    setSidebarOpen(false);
    if (brief) {
      setBriefOpen(true);
      requestAnimationFrame(() => window.document.getElementById('writing-brief')?.focus({ preventScroll: true }));
    }
  };

  const generate = useCallback(async () => {
    if (!canGenerate || generatingId) return;
    setGeneratingId(activeDocument.id);
    setBriefOpen(false);
    setView('write');
    try {
      const response = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: activeDocument.brief, mode, sourceDraft: useSourceDraft ? sourceDraft : undefined,
          currentDocument: mode === 'refine' && !useSourceDraft ? { title: activeDocument.title, html: activeDocument.html, css: activeDocument.css } : undefined,
          format: activeDocument.format, style: activeDocument.style, customStyle: activeDocument.customStyle || undefined,
          pageLimit: activeDocument.pageLimit, model: model || undefined,
        }),
      });
      const data = await response.json().catch(() => null) as (GenerateResponse & { error?: string }) | null;
      if (!response.ok || !data) throw new Error(data?.error || 'Unable to generate your document. Please try again.');
      if (!data.title || !data.html || typeof data.css !== 'string') {
        throw new Error('The writing service returned an incomplete document. Please try again.');
      }
      updateDocument({ title: data.title, html: data.html, css: data.css });
      notify(data.summary || 'Your new draft is ready.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Something went wrong. Please try again.', 'error');
    } finally { setGeneratingId(null); }
  }, [activeDocument, canGenerate, generatingId, mode, sourceDraft, useSourceDraft, model, updateDocument, notify]);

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

  const exportPdf = async () => {
    setExportOpen(false);
    try {
      const frame = await preparePrint(activeDocument);
      const printWindow = frame.contentWindow;
      if (!printWindow) {
        frame.remove();
        throw new Error('Could not open the print view.');
      }
      printWindow.addEventListener('afterprint', () => frame.remove(), { once: true });
      notify('Print dialog opened — choose “Save as PDF” to export.');
      printWindow.focus();
      printWindow.print();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not open the print view.', 'error');
    }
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

  const filteredDocuments = documents.filter((document) => document.title.toLowerCase().includes(search.toLowerCase()));

  return <div className="app-shell" onClick={() => exportOpen && setExportOpen(false)}>
    <Sidebar documents={documents} activeId={activeDocument.id} open={sidebarOpen} onSelect={selectDocument} onNew={() => newDocument()} onDocuments={() => setModal('documents')} onTemplates={() => setModal('templates')} onSettings={() => setModal('settings')} />
    {(sidebarOpen || briefOpen) && <button className="drawer-backdrop" aria-label="Close panel" onClick={() => { setSidebarOpen(false); setBriefOpen(false); }} />}
    <Editor document={activeDocument} view={view} saved={saved} generating={generatingId === activeDocument.id} exportOpen={exportOpen} onView={setView} onChange={(html) => updateDocument({ html })} onCssChange={(css) => updateDocument({ css })} onTitleChange={(title) => updateDocument({ title })} onExportOpen={setExportOpen} onExportPdf={exportPdf} onExportHtml={exportHtml} onShare={() => void share()} onOpenBrief={() => { setSidebarOpen(false); setBriefOpen(true); }} onMenu={() => { setBriefOpen(false); setSidebarOpen(true); }} />
    <BriefPanel key={activeDocument.id} open={briefOpen} mode={mode} prompt={activeDocument.brief} sourceDraft={sourceDraft} showSource={showSource} format={activeDocument.format} style={activeDocument.style} customStyle={activeDocument.customStyle ?? ''} pageLimit={activeDocument.pageLimit} generating={Boolean(generatingId)} canGenerate={canGenerate} hasDocument={hasDocument} onClose={() => setBriefOpen(false)} onMode={(mode) => updateDocument({ mode })} onPrompt={(brief) => updateDocument({ brief })} onSourceDraft={(sourceDraft) => { setShowSource(true); updateDocument({ sourceDraft }); }} onShowSource={setShowSource} onFormat={(format) => updateDocument({ format })} onStyle={(style) => updateDocument({ style })} onCustomStyle={(customStyle) => updateDocument({ customStyle })} onPageLimit={(pageLimit) => updateDocument({ pageLimit })} onGenerate={() => void generate()} />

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
        {modal === 'settings' && <form className="settings-content" onSubmit={(event) => {
          event.preventDefault();
          const preferredModel = String(new FormData(event.currentTarget).get('model') ?? '').trim();
          try {
            localStorage.setItem(MODEL_KEY, preferredModel);
            setModel(preferredModel);
            setModal(null);
            notify('Model preference saved.');
          } catch { notify('Could not save your model preference.', 'error'); }
        }}>
          <div className="settings-icon"><Settings2 size={24} /></div>
          <label htmlFor="model-name">Ollama Cloud model</label><p>Leave blank to use the server’s default model.</p>
          <input id="model-name" name="model" defaultValue={model} placeholder={serverModel} maxLength={120} />
          <div className="settings-note"><strong>Your environment, your key.</strong><p>Add <code>OLLAMA_API_KEY</code> on the server. Your key is never sent to the browser or stored in a document.</p></div>
          <button className="modal-primary"><Check size={16} /> Save preferences</button>
        </form>}
      </div>
    </div>}
    {toast && <div className={`toast toast--${toast.kind}`} role="status">{toast.kind === 'success' ? <Check size={17} /> : <span>!</span>}<p>{toast.message}</p><button onClick={() => setToast(null)} aria-label="Dismiss"><X size={15} /></button></div>}
  </div>;
}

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

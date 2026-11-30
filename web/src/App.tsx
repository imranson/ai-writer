import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getFormat, targetWords } from '../../shared/formats';
import { parseOutline, shouldDraftBySection } from '../../shared/outline';
import type { AppInfo, ModelInfo, WriteRequest } from '../../shared/types';
import { api, ApiError, download, streamWrite } from './api';
import { BriefPanel } from './components/BriefPanel';
import { type Busy, DocumentPanel, type ExportKind, type LastRun, type Sel } from './components/DocumentPanel';
import { Gallery } from './components/Gallery';
import { Icon } from './components/Icon';
import { Login } from './components/Login';
import { Settings } from './components/Settings';
import { Sidebar } from './components/Sidebar';
import { type Doc, loadDocs, loadSettings, newDoc, removeDoc, saveDoc, saveSettings, type Settings as SettingsT, titleFrom, uid, type Version, withVersion } from './store';
import { cleanOutput, renderMarkdown } from './text';

type RunResult = { text: string; aborted: boolean };
/** A write request without the per-user settings, which run() adds. */
type Task = WriteRequest extends infer R ? (R extends unknown ? Omit<R, 'model' | 'think' | 'temperature'> : never) : never;

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [bootError, setBootError] = useState('');
  const [docs, setDocs] = useState<Doc[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [settings, setSettings] = useState<SettingsT>(loadSettings);
  const [models, setModels] = useState<{ list: ModelInfo[]; warning?: string }>({ list: [] });
  const [showSettings, setShowSettings] = useState(false);
  const [showSidebar, setShowSidebar] = useState(false);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [lastRun, setLastRun] = useState<LastRun | null>(null);
  const [view, setView] = useState<'preview' | 'edit'>('preview');
  const [selection, setSelection] = useState<Sel | null>(null);
  const [toast, setToast] = useState<{ text: string; kind: 'error' | 'ok' } | null>(null);
  const [mobileTab, setMobileTab] = useState<'brief' | 'doc'>('brief');
  const abortRef = useRef<AbortController | null>(null);
  const dirty = useRef(new Set<string>());

  const doc = useMemo(() => docs.find((d) => d.id === activeId) ?? null, [docs, activeId]);
  const authed = info && (!info.authRequired || info.authenticated);

  /* ------------------------------------------------------------ boot */

  const boot = useCallback(async () => {
    try {
      setInfo(await api.info());
    } catch {
      setBootError('Cannot reach the server.');
    }
  }, []);

  useEffect(() => {
    void boot();
  }, [boot]);

  useEffect(() => {
    if (!authed) return;
    loadDocs()
      .then((d) => {
        setDocs(d);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
    api
      .models()
      .then((m) => setModels({ list: m.models, warning: m.warning }))
      .catch((e: Error) => setModels({ list: [], warning: e.message }));
  }, [authed]);

  useEffect(() => saveSettings(settings), [settings]);

  // Persist changed documents shortly after edits.
  useEffect(() => {
    if (!dirty.current.size) return;
    const t = setTimeout(() => {
      for (const id of dirty.current) {
        const d = docs.find((x) => x.id === id);
        if (d) saveDoc(d).catch(saveFailed);
      }
      dirty.current.clear();
    }, 400);
    return () => clearTimeout(t);
  }, [docs]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === 'error' ? 9000 : 2500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowSettings(false);
      setShowSidebar(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (abortRef.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  /* ---------------------------------------------------------- docs */

  function saveFailed(err: unknown) {
    console.error('[storage]', err);
    setToast({ text: 'Could not save to this browser’s storage. Export your work to keep it.', kind: 'error' });
  }

  const update = useCallback((id: string, fn: (d: Doc) => Doc) => {
    setDocs((all) =>
      all.map((d) => {
        if (d.id !== id) return d;
        const next = fn(d);
        if (next === d) return d;
        dirty.current.add(id);
        const auto = !next.titleEdited && next.content !== d.content ? titleFrom(next.content) : null;
        return { ...next, title: auto ?? next.title, updatedAt: Date.now() };
      }),
    );
  }, []);

  const onChange = useCallback((fn: (d: Doc) => Doc) => activeId && update(activeId, fn), [activeId, update]);

  function createDoc(formatId: string) {
    const d = newDoc(formatId, settings.language);
    setDocs((all) => [d, ...all]);
    saveDoc(d).catch(saveFailed);
    openDoc(d.id);
  }

  function openDoc(id: string | null) {
    if (busy) return;
    setActiveId(id);
    setSelection(null);
    setView('preview');
    setLastRun(null);
    setShowSidebar(false);
    setMobileTab('brief');
  }

  function deleteDoc(id: string) {
    setDocs((all) => all.filter((d) => d.id !== id));
    void removeDoc(id);
    if (id === activeId) setActiveId(null);
  }

  function duplicateDoc(id: string) {
    const src = docs.find((d) => d.id === id);
    if (!src) return;
    const copy: Doc = { ...structuredClone(src), id: uid(), title: `${src.title} (copy)`, titleEdited: true, createdAt: Date.now(), updatedAt: Date.now() };
    setDocs((all) => [copy, ...all]);
    saveDoc(copy).catch(saveFailed);
    openDoc(copy.id);
  }

  /* -------------------------------------------------------- writing */

  const fail = (err: unknown) => {
    const e = err as Error;
    if (e instanceof ApiError && e.status === 401) {
      setInfo((i) => (i ? { ...i, authenticated: false } : i));
      return;
    }
    setToast({ text: e.message || 'Something went wrong.', kind: 'error' });
  };

  /** Runs one streaming request, calling onText with the accumulated text (throttled). */
  async function run(req: Task, label: string, onText: (text: string) => void, progress?: string): Promise<RunResult> {
    const ac = abortRef.current ?? new AbortController();
    abortRef.current = ac;
    setBusy({ task: req.task, label, thinking: '', started: false, progress });
    let text = '';
    let thinking = '';
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      onText(text);
      setBusy((b) => (b ? { ...b, thinking, started: b.started || text.length > 0 } : b));
    };
    const full = {
      ...req,
      model: settings.model || undefined,
      think: settings.think,
      temperature: settings.temperature ?? undefined,
    } as WriteRequest;
    try {
      const done = await streamWrite(
        full,
        (e) => {
          if (e.t === 'delta') text += e.text;
          else if (e.t === 'thinking') thinking += e.text;
          else if (e.t === 'start') setLastRun({ model: e.model });
          else return;
          if (!timer) timer = setTimeout(flush, 60);
        },
        ac.signal,
      );
      if (timer) clearTimeout(timer);
      flush();
      setLastRun((r) => ({ model: r?.model ?? '', seconds: done.seconds, outputTokens: done.outputTokens, truncated: done.truncated }));
      return { text, aborted: false };
    } catch (err) {
      if (timer) clearTimeout(timer);
      if (ac.signal.aborted) {
        onText(text);
        return { text, aborted: true };
      }
      throw err;
    }
  }

  function finish() {
    abortRef.current = null;
    setBusy(null);
  }

  async function writeOutline(d: Doc) {
    setMobileTab('brief');
    try {
      const res = await run({ task: 'outline', brief: d.brief }, 'Planning the outline…', (t) => update(d.id, (x) => ({ ...x, outline: t })));
      update(d.id, (x) => ({ ...x, outline: cleanOutput(res.text) }));
      if (!res.aborted) setToast({ text: 'Outline ready. Edit it if you like, then press "Write from outline".', kind: 'ok' });
    } catch (err) {
      fail(err);
    } finally {
      finish();
    }
  }

  async function writeDraft(d: Doc) {
    const format = getFormat(d.brief.formatId);
    const total = targetWords(format, d.brief.length.preset, d.brief.length.words);
    const outline = d.useOutline ? d.outline.trim() : '';
    const parsed = parseOutline(outline);
    update(d.id, (x) => ({ ...withVersion(x, 'Before rewrite'), content: '' }));
    setSelection(null);
    setView('preview');
    setMobileTab('doc');
    try {
      if (outline && shouldDraftBySection(parsed, total)) {
        let soFar = '';
        for (let i = 0; i < parsed.sections.length; i++) {
          const prefix = soFar ? `${soFar.trimEnd()}\n\n` : '';
          const res = await run(
            { task: 'section', brief: d.brief, outline, sectionIndex: i, soFar },
            `Writing “${parsed.sections[i].heading}”`,
            (t) => update(d.id, (x) => ({ ...x, content: prefix + t })),
            `section ${i + 1} of ${parsed.sections.length}`,
          );
          soFar = prefix + cleanOutput(res.text);
          update(d.id, (x) => ({ ...x, content: soFar }));
          if (res.aborted) break;
        }
      } else {
        const res = await run({ task: 'draft', brief: d.brief, outline: outline || undefined }, `Writing your ${format.name.toLowerCase()}`, (t) =>
          update(d.id, (x) => ({ ...x, content: t })),
        );
        update(d.id, (x) => ({ ...x, content: cleanOutput(res.text) }));
      }
    } catch (err) {
      fail(err);
    } finally {
      finish();
    }
  }

  function primary() {
    if (!doc || busy) return;
    if (doc.useOutline && !doc.outline.trim()) void writeOutline(doc);
    else void writeDraft(doc);
  }

  async function revise(instruction: string, label: string) {
    if (!doc || busy) return;
    const d = doc;
    const original = d.content;
    const sel = selection && selection.end <= original.length ? selection : null;
    update(d.id, (x) => withVersion(x, `Before “${label}”`));
    setMobileTab('doc');
    try {
      if (sel) {
        const before = original.slice(0, sel.start);
        const after = original.slice(sel.end);
        const res = await run({ task: 'revise', brief: d.brief, document: original, instruction, selection: sel }, `Rewriting selection: ${label}`, (t) =>
          update(d.id, (x) => ({ ...x, content: before + t + after })),
        );
        if (res.aborted) update(d.id, (x) => ({ ...x, content: original }));
        else {
          const replacement = cleanOutput(res.text);
          // Keep the whitespace that surrounded the original selection.
          const lead = /^\s*/.exec(original.slice(sel.start, sel.end))![0];
          const trail = /\s*$/.exec(original.slice(sel.start, sel.end))![0];
          const text = lead + replacement + trail;
          update(d.id, (x) => ({ ...x, content: before + text + after }));
          setSelection({ start: sel.start, end: sel.start + text.length });
        }
      } else {
        const res = await run({ task: 'revise', brief: d.brief, document: original, instruction }, `Revising: ${label}`, (t) => update(d.id, (x) => ({ ...x, content: t })));
        const out = cleanOutput(res.text);
        update(d.id, (x) => ({ ...x, content: res.aborted || !out ? original : out }));
      }
    } catch (err) {
      update(d.id, (x) => ({ ...x, content: original }));
      fail(err);
    } finally {
      finish();
    }
  }

  async function continueWriting() {
    if (!doc || busy) return;
    const d = doc;
    const base = d.content.replace(/\s+$/, '');
    update(d.id, (x) => withVersion(x, 'Before “Continue”'));
    setSelection(null);
    setMobileTab('doc');
    try {
      // Start a new block for headings, lists and tables; otherwise continue the paragraph.
      const joiner = (t: string) => (!t || /^[\s,.;:!?)\]]/.test(t) ? '' : /^(#{1,6} |[-*+] |\d+\. |\|)/.test(t) ? '\n\n' : ' ');
      const res = await run({ task: 'continue', brief: d.brief, document: base }, 'Continuing', (t) => update(d.id, (x) => ({ ...x, content: base + joiner(t) + t })));
      const out = cleanOutput(res.text);
      update(d.id, (x) => ({ ...x, content: out ? base + joiner(out) + out : base }));
    } catch (err) {
      fail(err);
    } finally {
      finish();
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  function restore(v: Version) {
    if (!doc) return;
    update(doc.id, (x) => ({ ...withVersion(x, 'Before restore'), content: v.content }));
    setSelection(null);
    setToast({ text: 'Version restored.', kind: 'ok' });
  }

  /* --------------------------------------------------------- export */

  async function exportDoc(kind: ExportKind) {
    if (!doc) return;
    const name = (doc.title.replace(/[\\/:*?"<>|]+/g, '').trim() || 'document').slice(0, 80);
    try {
      if (kind === 'copy-md') {
        await navigator.clipboard.writeText(doc.content);
        setToast({ text: 'Markdown copied.', kind: 'ok' });
      } else if (kind === 'copy-rich') {
        const html = renderMarkdown(doc.content);
        const plain = new DOMParser().parseFromString(html, 'text/html').body.innerText;
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]);
        setToast({ text: 'Formatted text copied.', kind: 'ok' });
      } else if (kind === 'md') {
        download(new Blob([doc.content], { type: 'text/markdown' }), `${name}.md`);
      } else if (kind === 'docx') {
        download(await api.docx(doc.content, doc.title), `${name}.docx`);
      } else {
        setView('preview');
        setTimeout(() => window.print(), 50);
      }
    } catch (err) {
      fail(err);
    }
  }

  /* ---------------------------------------------------------- render */

  if (bootError) {
    return (
      <div className="center-screen">
        <div className="card login">
          <p>{bootError}</p>
          <button className="btn primary" onClick={() => location.reload()}>
            Retry
          </button>
        </div>
      </div>
    );
  }
  if (!info) return <div className="center-screen"><span className="spinner" /></div>;
  if (!authed) return <Login onDone={boot} />;

  const format = doc ? getFormat(doc.brief.formatId) : null;

  return (
    <div className="app">
      <header className="topbar">
        <button className="icon-btn" onClick={() => setShowSidebar(true)} title="Documents" aria-label="Documents">
          <Icon name="menu" size={18} />
        </button>
        <button className="brand" onClick={() => openDoc(null)} title="New document">
          <img src="/favicon.svg" alt="" width={22} height={22} /> AI Writer
        </button>
        {doc && (
          <div className="mobile-tabs" role="tablist">
            <button role="tab" aria-selected={mobileTab === 'brief'} className={mobileTab === 'brief' ? 'on' : ''} onClick={() => setMobileTab('brief')}>
              Brief
            </button>
            <button role="tab" aria-selected={mobileTab === 'doc'} className={mobileTab === 'doc' ? 'on' : ''} onClick={() => setMobileTab('doc')}>
              Document
            </button>
          </div>
        )}
        <div className="topbar-right">
          {!info.hasApiKey && <span className="badge warn" title="Set OLLAMA_API_KEY on the server">No API key</span>}
          <button className="model-pill" onClick={() => setShowSettings(true)} title="Model and settings">
            <span className="dot" /> {settings.model || info.defaultModel}
          </button>
          <button className="btn ghost sm" onClick={() => openDoc(null)} disabled={!!busy}>
            <Icon name="plus" /> <span className="hide-sm">New</span>
          </button>
          <button className="icon-btn" onClick={() => setShowSettings(true)} title="Settings" aria-label="Settings">
            <Icon name="settings" size={18} />
          </button>
        </div>
      </header>

      {!doc ? (
        loaded && <Gallery onPick={createDoc} recent={docs} onOpen={openDoc} />
      ) : (
        <main className={`workspace show-${mobileTab}`}>
          <section className="pane pane-brief" aria-label="Brief">
            <BriefPanel doc={doc} busy={!!busy} outlining={busy?.task === 'outline'} onChange={onChange} onPrimary={primary} onOutline={() => void writeOutline(doc)} onError={(t) => setToast({ text: t, kind: 'error' })} />
          </section>
          <section className="pane pane-doc" aria-label="Document">
            <DocumentPanel
              doc={doc}
              busy={busy}
              lastRun={lastRun}
              targetWords={targetWords(format!, doc.brief.length.preset, doc.brief.length.words)}
              view={view}
              setView={(v) => {
                setView(v);
                setSelection(null);
              }}
              selection={selection}
              setSelection={setSelection}
              onChange={onChange}
              onRevise={revise}
              onContinue={continueWriting}
              onStop={stop}
              onExport={exportDoc}
              onRestore={restore}
            />
          </section>
        </main>
      )}

      {showSidebar && (
        <Sidebar
          docs={docs}
          activeId={activeId}
          onOpen={openDoc}
          onNew={() => openDoc(null)}
          onDelete={deleteDoc}
          onDuplicate={duplicateDoc}
          onClose={() => setShowSidebar(false)}
        />
      )}

      {showSettings && (
        <Settings
          settings={settings}
          models={models.list}
          defaultModel={info.defaultModel}
          modelWarning={models.warning}
          authRequired={info.authRequired}
          onChange={setSettings}
          onClose={() => setShowSettings(false)}
          onLogout={async () => {
            await api.logout().catch(() => {});
            setShowSettings(false);
            setInfo({ ...info, authenticated: false });
          }}
        />
      )}

      {toast && (
        <div className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          <span>{toast.text}</span>
          <button className="icon-btn" onClick={() => setToast(null)} aria-label="Dismiss">
            <Icon name="x" size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

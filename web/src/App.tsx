import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type Analysis,
  type Fact,
  hashString,
  type ModelSettings,
  type PipelineEvent,
  type Report,
  type Requirement,
  type Source,
  type Version,
} from '../../shared/types';
import { api, type AppConfig, type SessionInfo, streamPipeline } from './api';
import { Brief } from './components/Brief';
import { Checklist } from './components/Checklist';
import { DocumentView, type ViewMode } from './components/DocumentView';
import { Login } from './components/Login';
import { Progress, type StageEntry } from './components/Progress';
import { ReportPanel } from './components/ReportPanel';
import { Settings } from './components/Settings';
import { type NewSource, Sources } from './components/Sources';
import { Spinner } from './components/ui';
import {
  activeVersion,
  analysisKey,
  currentFacts,
  download,
  factsForVersion,
  loadProjects,
  loadSettings,
  newProject,
  type Project,
  removeProject,
  saveProject,
  saveSettings,
  slug,
  uid,
} from './project';

type Tab = 'brief' | 'sources' | 'checklist';
interface RunState {
  kind: 'analyze' | 'generate' | 'refine' | 'verify' | 'facts';
  entries: StageEntry[];
  startedAt: number;
}

const needsFacts = (s: Source) => s.role === 'evidence' && (!s.facts || s.factsHash !== hashString(s.content));

function mergeRequirements(fresh: Requirement[], previous: Requirement[]): Requirement[] {
  const keep = previous.filter((r) => r.origin === 'manual' || r.origin === 'feedback');
  let n = fresh.length;
  return [...fresh, ...keep.map((r) => ({ ...r, id: `R${++n}` }))];
}

export function App() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [settings, setSettingsState] = useState<ModelSettings | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('brief');
  const [mode, setMode] = useState<ViewMode>('review');
  const [run, setRun] = useState<RunState | null>(null);
  const [liveText, setLiveText] = useState('');
  const [liveDraft, setLiveDraft] = useState<string | null>(null);
  const [liveReport, setLiveReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedFact, setSelectedFact] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showUnguarded, setShowUnguarded] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [renaming, setRenaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const saved = useRef(new Map<string, string>());

  /* ------------------------------------------------------------ boot */

  const boot = useCallback(async () => {
    try {
      const s = await api.session();
      setSession(s);
      if (s.authRequired && !s.authenticated) return;
      const [cfg, ps] = await Promise.all([api.config(), loadProjects()]);
      setConfig(cfg);
      setSettingsState(loadSettings(cfg.defaults));
      const list = ps.length ? ps : [newProject()];
      setProjects(list);
      setActiveId(localStorage.getItem('ai-writer:active') && list.some((p) => p.id === localStorage.getItem('ai-writer:active')) ? localStorage.getItem('ai-writer:active') : list[0].id);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    boot();
  }, [boot]);

  // persist changed projects (debounced)
  useEffect(() => {
    const t = setTimeout(() => {
      for (const p of projects) {
        if (saved.current.get(p.id) !== p.updatedAt) {
          saved.current.set(p.id, p.updatedAt);
          saveProject(p).catch((e) => setError(`Could not save locally: ${(e as Error).message}`));
        }
      }
    }, 400);
    return () => clearTimeout(t);
  }, [projects]);

  useEffect(() => {
    if (activeId) localStorage.setItem('ai-writer:active', activeId);
  }, [activeId]);

  const project = projects.find((p) => p.id === activeId) ?? null;
  const version = project ? activeVersion(project) : undefined;
  const facts = useMemo(() => (project ? currentFacts(project) : []), [project]);

  const updateById = useCallback((id: string, fn: (p: Project) => Project) => {
    setProjects((ps) => ps.map((p) => (p.id === id ? { ...fn(p), updatedAt: new Date().toISOString() } : p)));
  }, []);
  const update = useCallback((fn: (p: Project) => Project) => activeId && updateById(activeId, fn), [activeId, updateById]);

  const setSettings = (s: ModelSettings) => {
    setSettingsState(s);
    saveSettings(s);
  };

  /* ------------------------------------------------------- run plumbing */

  const begin = (kind: RunState['kind']) => {
    setError('');
    abortRef.current = new AbortController();
    setRun({ kind, entries: [], startedAt: Date.now() });
  };
  const end = () => {
    setRun(null);
    abortRef.current = null;
  };
  const stream = (path: string, body: unknown, onEvent: (e: PipelineEvent) => void) =>
    streamPipeline(
      path,
      body,
      (e) => {
        if (e.type === 'stage') setRun((r) => (r ? { ...r, entries: [...r.entries, { stage: e.stage, message: e.message, at: Date.now() }] } : r));
        onEvent(e);
      },
      abortRef.current?.signal,
    );
  const fail = (e: unknown) => setError(abortRef.current?.signal.aborted ? 'Cancelled.' : (e as Error).message);

  /** Extract facts for the given sources; returns the project with facts applied. */
  const extractFacts = async (p: Project, sources: Source[]): Promise<Project> => {
    let local = p;
    const queue = [...sources];
    const worker = async () => {
      for (let s = queue.shift(); s; s = queue.shift()) {
        const src = s;
        await stream('/api/facts', { source: { name: src.name, content: src.content }, settings }, (e) => {
          if (e.type !== 'facts') return;
          const patch = (x: Project) => ({ ...x, sources: x.sources.map((y) => (y.id === src.id ? { ...y, facts: e.facts, droppedFacts: e.dropped, factsHash: hashString(src.content) } : y)) });
          local = patch(local);
          updateById(p.id, patch);
        });
      }
    };
    await Promise.all([worker(), worker()]);
    return local;
  };

  /* ------------------------------------------------------------- actions */

  const analyze = async (p: Project, chained = false): Promise<Project | null> => {
    if (!settings) return null;
    if (!p.brief.instructions.trim()) {
      setError('Write your instructions first.');
      setTab('brief');
      return null;
    }
    if (!chained) begin('analyze');
    try {
      let local = await extractFacts(p, p.sources.filter(needsFacts));
      let analysis: Analysis | null = null;
      await stream(
        '/api/analyze',
        {
          brief: local.brief,
          guidelines: local.sources.filter((s) => s.role === 'guidelines').map((s) => ({ name: s.name, content: s.content, role: s.role })),
          jobDescription: local.jobDescription || undefined,
          sourceFacts: local.sources.filter((s) => s.role === 'evidence').map((s) => ({ sourceId: s.id, sourceName: s.name, facts: s.facts ?? [] })),
          settings,
        },
        (e) => {
          if (e.type === 'analysis') analysis = e.analysis;
        },
      );
      if (!analysis) throw new Error('Analysis did not complete.');
      const a: Analysis = analysis;
      const patch = (x: Project) => ({ ...x, analysis: a, analysisKey: analysisKey(x), requirements: mergeRequirements(a.requirements, x.requirements) });
      local = patch(local);
      updateById(p.id, patch);
      if (!chained) setTab('checklist');
      return local;
    } catch (e) {
      fail(e);
      return null;
    } finally {
      if (!chained) end();
    }
  };

  const contextDocs = (p: Project) => [
    ...p.sources.filter((s) => s.role === 'context').map((s) => ({ name: s.name, content: s.content, role: 'context' as const })),
    ...(p.jobDescription.trim() ? [{ name: 'Job description', content: p.jobDescription, role: 'context' as const }] : []),
  ];
  const sourceMeta = (p: Project) => p.sources.map((s) => ({ id: s.id, name: s.name, citation: s.citation }));

  const addVersion = (id: string, v: Omit<Version, 'id' | 'createdAt' | 'label' | 'facts'>, facts: Fact[], label: string) => {
    const full: Version = { ...v, facts, id: uid(), label, createdAt: new Date().toISOString() };
    updateById(id, (p) => ({ ...p, versions: [...p.versions, full], activeVersionId: full.id }));
    setSelected(null);
    setShowUnguarded(false);
  };

  const generate = async () => {
    if (!project || !settings) return;
    begin('generate');
    setLiveText('');
    setLiveDraft(null);
    setLiveReport(null);
    setMode('review');
    try {
      let p: Project | null = project;
      if (!p.analysis || p.analysisKey !== analysisKey(p) || p.sources.some(needsFacts)) {
        p = await analyze(p, true);
        if (!p) return;
      }
      const f = currentFacts(p);
      await stream(
        '/api/generate',
        { brief: p.brief, requirements: p.requirements, facts: f, contextDocs: contextDocs(p), sources: sourceMeta(p), settings },
        (e) => {
          if (e.type === 'delta') setLiveText((t) => t + e.text);
          else if (e.type === 'draft') setLiveDraft(e.annotated);
          else if (e.type === 'report') setLiveReport(e.report);
          else if (e.type === 'result') addVersion(p!.id, e.version, f, 'Draft');
        },
      );
    } catch (e) {
      fail(e);
    } finally {
      end();
    }
  };

  const refine = async (text: string, base?: Project) => {
    const p = base ?? project;
    const v = p ? activeVersion(p) : undefined;
    if (!p || !v || !settings) return;
    if (!base) begin('refine');
    setLiveText('');
    setLiveDraft(null);
    setLiveReport(null);
    try {
      const f = factsForVersion(v, currentFacts(p));
      await stream(
        '/api/refine',
        { brief: p.brief, requirements: p.requirements, facts: f, contextDocs: contextDocs(p), sources: sourceMeta(p), settings, annotated: v.annotated, feedback: text },
        (e) => {
          if (e.type === 'requirements') updateById(p.id, (x) => ({ ...x, requirements: e.requirements }));
          else if (e.type === 'draft') setLiveDraft(e.annotated);
          else if (e.type === 'report') setLiveReport(e.report);
          else if (e.type === 'result') addVersion(p.id, e.version, f, text ? `Refined: ${text.slice(0, 40)}${text.length > 40 ? '…' : ''}` : 'Re-verified');
        },
      );
      setFeedback('');
    } catch (e) {
      fail(e);
    } finally {
      end();
    }
  };

  const verifyEdit = async (annotated: string) => {
    if (!project || !version || !settings) return;
    begin('verify');
    setLiveDraft(annotated);
    setLiveReport(null);
    setMode('review');
    try {
      const f = factsForVersion(version, currentFacts(project));
      await stream(
        '/api/verify',
        { brief: project.brief, requirements: project.requirements, facts: f, contextDocs: contextDocs(project), sources: sourceMeta(project), settings, annotated },
        (e) => {
          if (e.type === 'report') setLiveReport(e.report);
          else if (e.type === 'result') addVersion(project.id, e.version, f, 'Edited by you');
        },
      );
    } catch (e) {
      fail(e);
    } finally {
      end();
    }
  };

  /** Upsert the "Your answers" evidence source with new Q/A text and extract its facts. */
  const upsertAnswers = async (p: Project, qa: string): Promise<Project> => {
    const existing = p.sources.find((s) => s.origin === 'answers');
    let local: Project;
    if (existing) {
      const content = existing.content.includes(qa) ? existing.content : `${existing.content}\n\n${qa}`.trim();
      local = { ...p, sources: p.sources.map((s) => (s.id === existing.id ? { ...s, content } : s)) };
    } else {
      local = {
        ...p,
        nextSourceNum: p.nextSourceNum + 1,
        sources: [...p.sources, { id: `S${p.nextSourceNum}`, name: 'Your answers', role: 'evidence', origin: 'answers', content: qa }],
      };
    }
    updateById(p.id, () => local);
    return extractFacts(local, local.sources.filter((s) => s.origin === 'answers'));
  };

  const saveAnswers = async () => {
    if (!project?.analysis) return;
    const qa = project.analysis.questions
      .filter((q) => project.answers[q.id]?.trim())
      .map((q) => `Q: ${q.question}\nA: ${project.answers[q.id].trim()}`)
      .join('\n\n');
    if (!qa) return;
    begin('facts');
    try {
      await upsertAnswers(project, qa);
    } catch (e) {
      fail(e);
    } finally {
      end();
    }
  };

  const fillMissing = async (answers: { missing: string; answer: string }[]) => {
    if (!project) return;
    begin('refine');
    try {
      const qa = answers.map((a) => `Q: ${a.missing}\nA: ${a.answer}`).join('\n\n');
      const local = await upsertAnswers(project, qa);
      await refine(`Replace these [[MISSING]] placeholders using the newly added facts from "Your answers": ${answers.map((a) => a.missing).join('; ')}.`, local);
    } catch (e) {
      fail(e);
      end();
    }
  };

  const addSources = (list: NewSource[]) =>
    update((p) => {
      let n = p.nextSourceNum;
      return { ...p, sources: [...p.sources, ...list.map((s) => ({ ...s, id: `S${n++}` }))], nextSourceNum: n };
    });

  const exportText = () => (version ? version.clean + (version.bibliography.length ? `\n\n## References\n\n${version.bibliography.map((b) => (b.startsWith('[') ? b : `- ${b}`)).join('\n')}\n` : '') : '');

  /* --------------------------------------------------------------- render */

  if (session?.authRequired && !session.authenticated) return <Login onDone={boot} />;
  if (!project || !settings) {
    return (
      <div className="boot">
        {error ? <p className="error">{error}</p> : <Spinner />}
      </div>
    );
  }

  const busy = run !== null;
  const reqCount = project.requirements.filter((r) => !r.superseded).length;
  const report = busy ? liveReport : showUnguarded ? null : version?.report;
  const versionFacts = version ? version.facts : facts;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/favicon.svg" alt="" width={24} height={24} />
          <span>AI Writer</span>
        </div>
        <div className="project-switch">
          {renaming ? (
            <input
              autoFocus
              defaultValue={project.name}
              onBlur={(e) => {
                const name = e.target.value.trim() || project.name;
                update((p) => ({ ...p, name }));
                setRenaming(false);
              }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          ) : (
            <select value={project.id} onChange={(e) => setActiveId(e.target.value)} disabled={busy} aria-label="Project">
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <button className="small" onClick={() => setRenaming(true)} disabled={busy}>
            Rename
          </button>
          <button
            className="small"
            disabled={busy}
            onClick={() => {
              const p = newProject();
              setProjects((ps) => [p, ...ps]);
              setActiveId(p.id);
              setTab('brief');
            }}
          >
            + New
          </button>
          <button
            className="small danger"
            disabled={busy}
            onClick={() => {
              if (!window.confirm(`Delete "${project.name}"? This cannot be undone.`)) return;
              removeProject(project.id);
              const rest = projects.filter((p) => p.id !== project.id);
              const next = rest.length ? rest : [newProject()];
              setProjects(next);
              setActiveId(next[0].id);
            }}
          >
            Delete
          </button>
        </div>
        <button className="icon settings" onClick={() => setShowSettings(true)} aria-label="Settings" title="Settings">
          ⚙
        </button>
      </header>

      {session && !session.configured && <div className="banner warn">The server has no OLLAMA_API_KEY configured — writing will fail until it is set.</div>}

      <main className="layout">
        <aside className="left">
          <nav className="tabs" role="tablist">
            {(
              [
                ['brief', 'Brief'],
                ['sources', `Sources${project.sources.length ? ` (${project.sources.length})` : ''}`],
                ['checklist', `Checklist${reqCount ? ` (${reqCount})` : ''}`],
              ] as [Tab, string][]
            ).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </nav>
          <div className="panel-scroll">
            {tab === 'brief' && <Brief project={project} onChange={update} />}
            {tab === 'sources' && <Sources project={project} onChange={update} onAdd={addSources} webSearch={!!config?.webSearch} />}
            {tab === 'checklist' && <Checklist project={project} facts={facts} onChange={update} onSaveAnswers={saveAnswers} busy={busy} />}
          </div>
          <footer className="actions">
            <button onClick={() => analyze(project)} disabled={busy}>
              {run?.kind === 'analyze' ? <Spinner /> : null} Analyze
            </button>
            <button className="primary grow" onClick={generate} disabled={busy || !project.brief.instructions.trim()}>
              {run?.kind === 'generate' ? <Spinner /> : null} {version ? 'Write new draft' : 'Write document'}
            </button>
          </footer>
        </aside>

        <section className="center">
          <div className="doc-toolbar">
            {project.versions.length > 0 && (
              <select
                value={version?.id}
                disabled={busy}
                onChange={(e) => {
                  update((p) => ({ ...p, activeVersionId: e.target.value }));
                  setSelected(null);
                  setShowUnguarded(false);
                }}
                aria-label="Version"
              >
                {[...project.versions].reverse().map((v, i) => (
                  <option key={v.id} value={v.id}>
                    v{project.versions.length - i} · {v.label} · {new Date(v.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </option>
                ))}
              </select>
            )}
            <div className="seg-toggle" role="group" aria-label="View">
              {(['review', 'clean', 'edit'] as ViewMode[]).map((m) => (
                <button key={m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)} disabled={busy || (!version && m !== 'review')}>
                  {m === 'review' ? 'Review' : m === 'clean' ? 'Final' : 'Edit'}
                </button>
              ))}
            </div>
            {version?.annotatedBeforeGuard && mode === 'review' && !busy && (
              <label className="toggle">
                <input type="checkbox" checked={showUnguarded} onChange={(e) => setShowUnguarded(e.target.checked)} /> Show before final guard
              </label>
            )}
            <div className="spacer" />
            {mode === 'review' && (
              <div className="legend" aria-label="Legend">
                <span className="v-supported">verified</span>
                <span className="v-partial">partial</span>
                <span className="v-unsupported">unsupported</span>
                <span className="v-general_knowledge">general</span>
              </div>
            )}
            {version && !busy && (
              <div className="exports">
                <button className="small" onClick={() => navigator.clipboard.writeText(exportText())} title="Copy final Markdown">
                  Copy
                </button>
                <button className="small" onClick={() => download(new Blob([exportText()], { type: 'text/markdown' }), `${slug(project.name)}.md`)}>
                  .md
                </button>
                <button
                  className="small"
                  onClick={async () => {
                    try {
                      download(await api.exportDocx(version.clean, version.bibliography, project.name), `${slug(project.name)}.docx`);
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  .docx
                </button>
                <button
                  className="small"
                  onClick={() => {
                    setMode('clean');
                    setTimeout(() => window.print(), 100);
                  }}
                >
                  PDF
                </button>
              </div>
            )}
          </div>

          {run && <Progress entries={run.entries} startedAt={run.startedAt} onCancel={() => abortRef.current?.abort()} />}
          {error && (
            <div className="banner error" role="alert">
              {error}
              <button className="icon" onClick={() => setError('')} aria-label="Dismiss">
                ×
              </button>
            </div>
          )}

          <div className="doc-scroll">
            <DocumentView
              version={version}
              liveText={liveText}
              liveDraft={liveDraft}
              liveReport={liveReport}
              running={busy && (run?.kind === 'generate' || run?.kind === 'refine' || run?.kind === 'verify')}
              mode={mode}
              selected={selected}
              showUnguarded={showUnguarded}
              onSelect={(sid, fid) => {
                setSelected(sid);
                setSelectedFact(fid ?? null);
              }}
              onSaveEdit={verifyEdit}
            />
          </div>

          {version && !busy && mode !== 'edit' && (
            <form
              className="refine"
              onSubmit={(e) => {
                e.preventDefault();
                if (feedback.trim()) refine(feedback.trim());
              }}
            >
              <textarea
                rows={2}
                placeholder="Ask for changes — e.g. “Make the summary punchier and move Education above Experience.” Every detail becomes a tracked requirement."
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && feedback.trim()) refine(feedback.trim());
                }}
              />
              <button className="primary" disabled={!feedback.trim()}>
                Refine
              </button>
            </form>
          )}
        </section>

        <aside className="right">
          <ReportPanel
            version={busy ? undefined : version}
            report={report}
            facts={versionFacts}
            requirements={busy ? project.requirements : (version?.requirements ?? project.requirements)}
            selected={selected}
            selectedFact={selectedFact}
            onSelect={(id) => {
              setSelected(id);
              setSelectedFact(null);
            }}
            onFillMissing={fillMissing}
            busy={busy}
          />
        </aside>
      </main>

      {showSettings && (
        <Settings
          settings={settings}
          config={config}
          onChange={setSettings}
          onClose={() => setShowSettings(false)}
          onLogout={
            session?.authRequired
              ? async () => {
                  await api.logout();
                  setShowSettings(false);
                  setProjects([]);
                  boot();
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

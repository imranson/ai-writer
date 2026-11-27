import { useRef, useState } from 'react';
import { type CitationMeta, hashString, type Source, type SourceRole } from '../../../shared/types';
import { api, type ReferenceCheck, type ScholarlyResult, type WebResult } from '../api';
import type { Project } from '../project';
import { Collapsible, Empty, Modal, Spinner } from './ui';

export type NewSource = Omit<Source, 'id'>;

type Dialog = null | 'paste' | 'url' | 'web' | 'scholarly' | 'doi' | 'check';

const ROLE_HELP: Record<SourceRole, string> = {
  evidence: 'Facts may be drawn from it',
  context: 'Tailoring/style only — never used as facts',
  guidelines: 'Rules the document must follow',
};

function citationLabel(c?: CitationMeta) {
  if (!c) return null;
  const who = c.authors[0]?.family ?? '';
  return `${who}${c.authors.length > 1 ? ' et al.' : ''}${c.year ? ` ${c.year}` : ''}`.trim() || c.title || 'citation';
}

function authorsToText(c?: CitationMeta) {
  return (c?.authors ?? []).map((a) => (a.given ? `${a.family}, ${a.given}` : a.family)).join('; ');
}
function textToAuthors(s: string) {
  return s
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const [family, given] = x.split(',').map((y) => y.trim());
      return given ? { family, given } : { family };
    });
}

export function Sources({
  project,
  onChange,
  onAdd,
  webSearch,
}: {
  project: Project;
  onChange: (fn: (p: Project) => Project) => void;
  onAdd: (s: NewSource[]) => void;
  webSearch: boolean;
}) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const research = project.brief.docType === 'research_paper' || project.brief.citationStyle !== 'none';

  const update = (id: string, patch: Partial<Source>) => onChange((p) => ({ ...p, sources: p.sources.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    setError('');
    try {
      const { results } = await api.parseFiles([...files]);
      const errors = results.filter((r) => r.error).map((r) => r.error);
      const ok = results.filter((r) => r.content);
      const added: NewSource[] = [];
      for (const r of ok) {
        let citation: CitationMeta | undefined;
        if (r.doi && research) {
          try {
            citation = (await api.doi(r.doi)).meta;
          } catch {
            /* not resolvable — leave without citation */
          }
        }
        added.push({ name: r.name, role: 'evidence', origin: 'file', content: r.content!, citation });
      }
      if (added.length) onAdd(added);
      if (errors.length) setError(errors.join(' · '));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="stack">
      <div className="toolbar wrap">
        <button onClick={() => fileRef.current?.click()} disabled={uploading}>
          {uploading ? <Spinner /> : '⬆'} Upload files
        </button>
        <button onClick={() => setDialog('paste')}>✎ Paste text</button>
        <button onClick={() => setDialog('url')} disabled={!webSearch} title={webSearch ? '' : 'Requires OLLAMA_API_KEY'}>
          🔗 From URL
        </button>
        <button onClick={() => setDialog('web')} disabled={!webSearch} title={webSearch ? '' : 'Requires OLLAMA_API_KEY'}>
          ⌕ Web search
        </button>
        <button onClick={() => setDialog('scholarly')}>🎓 Scholarly search</button>
        <button onClick={() => setDialog('doi')}>DOI</button>
        <button onClick={() => setDialog('check')}>✓ Check a reference list</button>
        <input ref={fileRef} type="file" multiple hidden accept=".pdf,.docx,.txt,.md,.markdown,.html,.htm,.csv,.tsv,.json,.tex,.bib" onChange={(e) => upload(e.target.files)} />
      </div>
      {error && <p className="error">{error}</p>}

      {project.sources.length === 0 ? (
        <Empty title="No sources yet">
          Add the material the document must be based on — your CV, notes, data, papers, web pages. In strict mode, nothing outside your sources and instructions can appear in the document.
        </Empty>
      ) : (
        <ul className="sources">
          {project.sources.map((s) => (
            <SourceItem key={s.id} source={s} research={research} onUpdate={(patch) => update(s.id, patch)} onRemove={() => onChange((p) => ({ ...p, sources: p.sources.filter((x) => x.id !== s.id) }))} />
          ))}
        </ul>
      )}

      {dialog === 'paste' && <PasteDialog onClose={() => setDialog(null)} onAdd={(s) => (onAdd([s]), setDialog(null))} />}
      {dialog === 'url' && <UrlDialog onClose={() => setDialog(null)} onAdd={(s) => (onAdd([s]), setDialog(null))} />}
      {dialog === 'web' && <WebDialog onClose={() => setDialog(null)} onAdd={(s) => (onAdd(s), setDialog(null))} />}
      {dialog === 'scholarly' && <ScholarlyDialog onClose={() => setDialog(null)} onAdd={(s) => (onAdd(s), setDialog(null))} />}
      {dialog === 'doi' && <DoiDialog onClose={() => setDialog(null)} onAdd={(s) => (onAdd([s]), setDialog(null))} />}
      {dialog === 'check' && <CheckDialog onClose={() => setDialog(null)} onAdd={(s) => onAdd([s])} />}
    </div>
  );
}

function SourceItem({ source: s, research, onUpdate, onRemove }: { source: Source; research: boolean; onUpdate: (p: Partial<Source>) => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const fresh = s.facts && s.factsHash === hashString(s.content);
  const c = s.citation;
  const setCite = (patch: Partial<CitationMeta>) => onUpdate({ citation: { authors: [], ...c, ...patch, verifiedBy: 'manual' } });
  return (
    <li className="source">
      <div className="source-head">
        <button className="icon" onClick={() => setOpen(!open)} aria-label={open ? 'Collapse' : 'Expand'}>
          {open ? '▾' : '▸'}
        </button>
        <input className="source-name" value={s.name} onChange={(e) => onUpdate({ name: e.target.value })} aria-label="Source name" />
        <select value={s.role} onChange={(e) => onUpdate({ role: e.target.value as SourceRole })} title={ROLE_HELP[s.role]} className={`role role-${s.role}`}>
          <option value="evidence">Evidence</option>
          <option value="context">Context</option>
          <option value="guidelines">Guidelines</option>
        </select>
        <button className="icon danger" onClick={onRemove} aria-label="Remove source">
          🗑
        </button>
      </div>
      <div className="source-meta">
        <span>{s.id}</span>
        <span>{s.content.length.toLocaleString()} chars</span>
        {s.role === 'evidence' &&
          (fresh ? (
            <span className="ok">
              {s.facts!.filter((f) => !f.excluded).length} facts{s.droppedFacts ? ` · ${s.droppedFacts} rejected` : ''}
            </span>
          ) : (
            <span className="muted">facts not extracted yet</span>
          ))}
        {c && (
          <span className={c.verifiedBy === 'crossref' || c.verifiedBy === 'openalex' ? 'ok' : c.verifiedBy === 'fetched' ? 'muted' : 'warn'} title={c.title}>
            {c.verifiedBy === 'crossref' || c.verifiedBy === 'openalex' ? '✓ ' : ''}
            {citationLabel(c)}
            {c.verifiedBy === 'manual' ? ' (unverified)' : ''}
          </span>
        )}
      </div>
      {open && (
        <div className="source-body">
          <textarea rows={8} value={s.content} onChange={(e) => onUpdate({ content: e.target.value })} aria-label="Source content" />
          {(research || c) && (
            <Collapsible title="Citation details" defaultOpen={!!c}>
              <div className="form-grid compact">
                <label>
                  Title
                  <input value={c?.title ?? ''} onChange={(e) => setCite({ title: e.target.value })} />
                </label>
                <label>
                  Authors <small className="muted">Family, Given; Family, Given</small>
                  <input value={authorsToText(c)} onChange={(e) => setCite({ authors: textToAuthors(e.target.value) })} />
                </label>
                <div className="row two">
                  <label>
                    Year
                    <input inputMode="numeric" value={c?.year ?? ''} onChange={(e) => setCite({ year: Number(e.target.value) || undefined })} />
                  </label>
                  <label>
                    Journal / venue / site
                    <input value={c?.venue ?? ''} onChange={(e) => setCite({ venue: e.target.value })} />
                  </label>
                </div>
                <div className="row two">
                  <label>
                    DOI
                    <input value={c?.doi ?? ''} onChange={(e) => setCite({ doi: e.target.value })} />
                  </label>
                  <label>
                    URL
                    <input value={c?.url ?? ''} onChange={(e) => setCite({ url: e.target.value })} />
                  </label>
                </div>
                {c && (
                  <button className="small" onClick={() => onUpdate({ citation: undefined })}>
                    Remove citation
                  </button>
                )}
              </div>
            </Collapsible>
          )}
        </div>
      )}
    </li>
  );
}

/* ---------------------------------------------------------------- dialogs */

function useAsync() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function PasteDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (s: NewSource) => void }) {
  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const [role, setRole] = useState<SourceRole>('evidence');
  return (
    <Modal title="Paste text" onClose={onClose} wide>
      <div className="form-grid">
        <div className="row two">
          <label>
            Name
            <input value={name} autoFocus placeholder="e.g. My current CV, Interview notes" onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Role
            <select value={role} onChange={(e) => setRole(e.target.value as SourceRole)}>
              <option value="evidence">Evidence — facts may be drawn from it</option>
              <option value="context">Context — tailoring/style only</option>
              <option value="guidelines">Guidelines — rules to follow</option>
            </select>
          </label>
        </div>
        <label>
          Text
          <textarea rows={14} value={content} onChange={(e) => setContent(e.target.value)} />
        </label>
      </div>
      <div className="row end">
        <button onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!content.trim()} onClick={() => onAdd({ name: name.trim() || 'Pasted text', role, origin: 'paste', content })}>
          Add source
        </button>
      </div>
    </Modal>
  );
}

function UrlDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (s: NewSource) => void }) {
  const [url, setUrl] = useState('');
  const { busy, error, run } = useAsync();
  return (
    <Modal title="Add a web page" onClose={onClose}>
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const page = await api.fetchUrl(url.trim());
            const host = new URL(page.url).hostname.replace(/^www\./, '');
            onAdd({
              name: page.title || host,
              role: 'evidence',
              origin: 'url',
              content: page.content,
              citation: { title: page.title, authors: [], venue: host, url: page.url, accessed: new Date().toISOString().slice(0, 10), type: 'web', verifiedBy: 'fetched' },
            });
          });
        }}
      >
        <label>
          URL
          <input type="url" autoFocus required placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="row end">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !url}>
            {busy ? <Spinner /> : null} Fetch page
          </button>
        </div>
      </form>
    </Modal>
  );
}

function WebDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (s: NewSource[]) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<WebResult[]>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const search = useAsync();
  const adding = useAsync();
  return (
    <Modal title="Web search" onClose={onClose} wide>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          search.run(async () => {
            setResults((await api.webSearch(q)).results);
            setPicked(new Set());
          });
        }}
      >
        <input autoFocus placeholder="Search the web…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="primary" disabled={search.busy || q.length < 2}>
          {search.busy ? <Spinner /> : 'Search'}
        </button>
      </form>
      {search.error && <p className="error">{search.error}</p>}
      <ul className="results">
        {results.map((r, i) => (
          <li key={r.url + i}>
            <label className="check">
              <input type="checkbox" checked={picked.has(i)} onChange={() => setPicked((s) => (s.has(i) ? (s.delete(i), new Set(s)) : new Set(s.add(i))))} />
              <span>
                <strong>{r.title}</strong>
                <a href={r.url} target="_blank" rel="noreferrer noopener" className="url">
                  {r.url}
                </a>
                <span className="snippet">{r.content.slice(0, 260)}…</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {adding.error && <p className="error">{adding.error}</p>}
      <div className="row end">
        <span className="muted">Full pages are fetched when added.</span>
        <button onClick={onClose}>Cancel</button>
        <button
          className="primary"
          disabled={picked.size === 0 || adding.busy}
          onClick={() =>
            adding.run(async () => {
              const out: NewSource[] = [];
              for (const i of picked) {
                const r = results[i];
                let content = r.content;
                let title = r.title;
                try {
                  const page = await api.fetchUrl(r.url);
                  content = page.content || content;
                  title = page.title || title;
                } catch {
                  /* fall back to search snippet */
                }
                const host = new URL(r.url).hostname.replace(/^www\./, '');
                out.push({
                  name: title || host,
                  role: 'evidence',
                  origin: 'web_search',
                  content,
                  citation: { title, authors: [], venue: host, url: r.url, accessed: new Date().toISOString().slice(0, 10), type: 'web', verifiedBy: 'fetched' },
                });
              }
              onAdd(out);
            })
          }
        >
          {adding.busy ? <Spinner /> : null} Add {picked.size || ''} selected
        </button>
      </div>
    </Modal>
  );
}

function scholarlyContent(r: ScholarlyResult) {
  const m = r.meta;
  return [
    `Title: ${m.title ?? ''}`,
    `Authors: ${m.authors.map((a) => [a.given, a.family].filter(Boolean).join(' ')).join(', ')}`,
    m.year ? `Year: ${m.year}` : '',
    m.venue ? `Published in: ${m.venue}` : '',
    m.doi ? `DOI: ${m.doi}` : '',
    '',
    r.abstract ? `Abstract: ${r.abstract}` : '(No abstract available — upload the full text for more detail.)',
  ]
    .filter((x) => x !== '')
    .join('\n');
}

function ScholarlyDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (s: NewSource[]) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ScholarlyResult[]>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const search = useAsync();
  return (
    <Modal title="Scholarly search (OpenAlex)" onClose={onClose} wide>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          search.run(async () => {
            setResults((await api.scholarly(q)).results);
            setPicked(new Set());
          });
        }}
      >
        <input autoFocus placeholder="Topic, title, or author…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="primary" disabled={search.busy || q.length < 2}>
          {search.busy ? <Spinner /> : 'Search'}
        </button>
      </form>
      {search.error && <p className="error">{search.error}</p>}
      <ul className="results">
        {results.map((r, i) => (
          <li key={(r.meta.doi ?? r.meta.title ?? '') + i}>
            <label className="check">
              <input type="checkbox" checked={picked.has(i)} onChange={() => setPicked((s) => (s.has(i) ? (s.delete(i), new Set(s)) : new Set(s.add(i))))} />
              <span>
                <strong>{r.meta.title}</strong>
                <span className="muted">
                  {r.meta.authors
                    .slice(0, 4)
                    .map((a) => a.family)
                    .join(', ')}
                  {r.meta.authors.length > 4 ? ' et al.' : ''} · {r.meta.year ?? 'n.d.'} · {r.meta.venue ?? '—'} · cited {r.citedBy}×
                </span>
                <span className="snippet">{r.abstract ? `${r.abstract.slice(0, 300)}…` : 'No abstract available.'}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="row end">
        <span className="muted">Adds title + abstract with verified metadata. Upload the PDF for full-text facts.</span>
        <button onClick={onClose}>Cancel</button>
        <button
          className="primary"
          disabled={picked.size === 0}
          onClick={() =>
            onAdd([...picked].map((i) => ({ name: results[i].meta.title ?? 'Paper', role: 'evidence' as const, origin: 'scholarly' as const, content: scholarlyContent(results[i]), citation: results[i].meta })))
          }
        >
          Add {picked.size || ''} selected
        </button>
      </div>
    </Modal>
  );
}

function DoiDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (s: NewSource) => void }) {
  const [doi, setDoi] = useState('');
  const { busy, error, run } = useAsync();
  return (
    <Modal title="Add by DOI" onClose={onClose}>
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const r = await api.doi(doi);
            onAdd({ name: r.meta.title ?? doi, role: 'evidence', origin: 'doi', content: scholarlyContent({ meta: r.meta, abstract: r.abstract, citedBy: 0 }), citation: r.meta });
          });
        }}
      >
        <label>
          DOI
          <input autoFocus placeholder="10.1038/s41586-020-2649-2" value={doi} onChange={(e) => setDoi(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="row end">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy || doi.length < 6}>
            {busy ? <Spinner /> : null} Look up
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CheckDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (s: NewSource) => void }) {
  const [text, setText] = useState('');
  const [results, setResults] = useState<ReferenceCheck[] | null>(null);
  const { busy, error, run } = useAsync();
  return (
    <Modal title="Check a reference list" onClose={onClose} wide>
      <p className="muted">Paste references (one per line or paragraph). Each is looked up in Crossref to detect fabricated or mis-cited works.</p>
      <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Vaswani, A., et al. (2017). Attention is all you need…" />
      <div className="row end">
        <button className="primary" disabled={busy || text.trim().length < 10} onClick={() => run(async () => setResults((await api.checkRefs(text)).results))}>
          {busy ? <Spinner /> : null} Check references
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {results && (
        <ul className="refcheck">
          {results.map((r, i) => (
            <li key={i} className={`rc-${r.status}`}>
              <span className="badge">{r.status === 'verified' ? '✓ Verified' : r.status === 'possible' ? '? Check' : '✗ Not found'}</span>
              <div>
                <div>{r.reference}</div>
                <small className="muted">{r.note}</small>
                {r.match && (
                  <small>
                    Match: {r.match.title} ({r.match.year ?? 'n.d.'}){r.match.doi ? ` · doi:${r.match.doi}` : ''}{' '}
                    <button
                      className="link"
                      onClick={() =>
                        onAdd({ name: r.match!.title ?? 'Reference', role: 'evidence', origin: 'doi', content: scholarlyContent({ meta: r.match!, abstract: '', citedBy: 0 }), citation: r.match })
                      }
                    >
                      Add as source
                    </button>
                  </small>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

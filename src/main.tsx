import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpRight,
  BookOpen,
  Feather,
  FileText,
  FolderOpen,
  LayoutGrid,
  Plus,
  Search,
  Sparkle,
  Upload,
} from 'lucide-react'
import '@fontsource-variable/dm-sans/wght.css'
import '@fontsource-variable/playfair-display/wght.css'
import './style.css'
import {
  currentKey,
  escapeHtml,
  freshDraft,
  persist,
  readLibrary,
  type Draft,
} from './documents'
import { htmlDraft, markdownDraft } from './editor'
import Studio from './Studio'

function Stationery() {
  return (
    <div className="stationery" aria-hidden="true">
      <div className="dot-field" />
      <div className="orbit" />
      <div className="notebook">
        <div className="book-back" />
        <div className="book-pages" />
        <div className="book-cover">
          <div className="binding" />
          <div className="book-label">
            <i />
            <i />
            <i />
          </div>
          <div className="elastic" />
        </div>
        <div className="ribbon" />
      </div>
      <div className="fountain-pen">
        <div className="nib" />
        <div className="grip" />
        <div className="barrel" />
        <div className="clip" />
      </div>
      <Sparkle className="spark spark-one" size={27} />
      <Sparkle className="spark spark-two" size={15} />
      <Sparkle className="spark spark-three" size={16} />
    </div>
  )
}

function App() {
  const [initial] = useState(readLibrary)
  const [docs, setDocs] = useState(initial.docs)
  const [active, setActive] = useState(initial.current)
  const [saved, setSaved] = useState(!initial.failed)
  const [tab, setTab] = useState<'studio' | 'library'>('studio')
  const [search, setSearch] = useState('')
  const [importError, setImportError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const draft = docs.find((d) => d.id === active)!
  function select(id: string) {
    setActive(id)
    setTab('studio')
    setImportError('')
    try {
      localStorage.setItem(currentKey, id)
    } catch {
      setSaved(false)
    }
  }
  function store(d: Draft) {
    try {
      persist(d)
      setSaved(true)
    } catch {
      setSaved(false)
    }
  }
  function add(d: Draft) {
    store(d)
    setDocs((all) => [d, ...all])
    select(d.id)
  }
  function update(change: Partial<Draft>) {
    const next = { ...draft, ...change, updated: Date.now() }
    store(next)
    setDocs((all) => all.map((d) => (d.id === next.id ? next : d)))
  }
  async function importFile(file?: File) {
    if (!file) return
    setImportError('')
    try {
      if (file.size > 1024 * 1024)
        throw new Error('Choose a document smaller than 1 MB.')
      const name = file.name.replace(/\.[^.]+$/, '')
      const text = await file.text()
      if (/\.html?$/i.test(file.name)) add(htmlDraft(text, name))
      else if (/\.(md|markdown)$/i.test(file.name))
        add(markdownDraft(text, 'General writing', name))
      else if (/\.txt$/i.test(file.name))
        add({
          ...freshDraft(),
          title: name,
          html: text
            .split(/\r?\n/)
            .map((line) => '<p>' + escapeHtml(line) + '</p>')
            .join(''),
        })
      else throw new Error('Choose a Markdown, HTML, or plain-text file.')
    } catch (ex) {
      setImportError(
        ex instanceof Error ? ex.message : 'Could not open that document.',
      )
    } finally {
      if (input.current) input.current.value = ''
    }
  }
  const library = docs
    .filter((d) => d.title.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => b.updated - a.updated)
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <button
            className="brand"
            onClick={() => setTab('studio')}
            aria-label="Folio workspace"
          >
            <span className="brand-icon">
              <Feather size={21} />
            </span>
            Folio
          </button>
          <div className="nav-rule" />
          <nav aria-label="Main navigation">
            <button
              className={tab === 'studio' ? 'current' : ''}
              onClick={() => setTab('studio')}
            >
              <LayoutGrid size={15} />
              Workspace
            </button>
            <button
              className={tab === 'library' ? 'current' : ''}
              onClick={() => setTab('library')}
            >
              <FolderOpen size={16} />
              Documents
            </button>
          </nav>
          <button
            className="new-doc"
            aria-label="New document"
            onClick={() => add(freshDraft())}
          >
            <Plus size={16} />
            <span>New document</span>
          </button>
        </div>
      </header>
      <main>
        <div className="hero">
          <div className="hero-copy">
            <span className="hero-eyebrow">
              <span className="eyebrow-line" />
              {tab === 'studio' ? 'PERSONAL WORKSPACE' : 'PERSONAL LIBRARY'}
            </span>
            <h1>{tab === 'studio' ? 'Writing studio' : 'Your documents'}</h1>
            <p>
              {tab === 'studio'
                ? 'A space to compose, refine, and bring your ideas into focus.'
                : 'Open a saved draft or import a document to keep writing.'}
            </p>
          </div>
          <Stationery />
        </div>
        {tab === 'studio' ? (
          <Studio
            key={active}
            draft={draft}
            update={update}
            add={add}
            saved={saved}
          />
        ) : (
          <section className="library panel">
            <div className="library-top">
              <div className="editor-label">
                <BookOpen size={18} />
                <h2>Documents</h2>
                <span className="count">{docs.length}</span>
              </div>
              <button
                className="secondary"
                onClick={() => input.current?.click()}
              >
                <Upload size={15} />
                Import document
              </button>
            </div>
            <input
              hidden
              ref={input}
              type="file"
              accept=".md,.markdown,.txt,.html,.htm"
              onChange={(e) => void importFile(e.target.files?.[0])}
            />
            {importError && (
              <p role="alert" className="error">
                {importError}
              </p>
            )}
            <div className="search">
              <Search size={17} />
              <input
                aria-label="Search documents"
                placeholder="Search documents"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="doc-list">
              {library.map((d) => (
                <button key={d.id} onClick={() => select(d.id)}>
                  <span className="list-icon">
                    <FileText size={20} />
                  </span>
                  <span className="list-copy">
                    <b>{d.title || 'Untitled document'}</b>
                    <small>
                      {d.format} ·{' '}
                      {new Date(d.updated).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </small>
                  </span>
                  <ArrowUpRight size={16} />
                </button>
              ))}
              {!library.length && <p>No documents match your search.</p>}
            </div>
            <p className="library-note">Documents are saved in this browser.</p>
          </section>
        )}
      </main>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)

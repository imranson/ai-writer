import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import {
  Bold,
  Check,
  ChevronDown,
  CodeXml,
  Download,
  FileDown,
  FileText,
  Italic,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  Printer,
  Quote,
  Redo2,
  Undo2,
} from 'lucide-react'
import Assistant from './Assistant'
import { Dialog } from './controls'
import { clean, download, escapeHtml, type Draft } from './documents'
import { extensions, markdownDraft } from './editor'

function Toolbar({ editor, source }: { editor: Editor; source: () => void }) {
  const buttons = [
    {
      label: 'Bold',
      Icon: Bold,
      active: editor.isActive('bold'),
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: 'Italic',
      Icon: Italic,
      active: editor.isActive('italic'),
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: 'Bulleted list',
      Icon: List,
      active: editor.isActive('bulletList'),
      run: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      label: 'Numbered list',
      Icon: ListOrdered,
      active: editor.isActive('orderedList'),
      run: () => editor.chain().focus().toggleOrderedList().run(),
    },
    {
      label: 'Block quote',
      Icon: Quote,
      active: editor.isActive('blockquote'),
      run: () => editor.chain().focus().toggleBlockquote().run(),
    },
  ]
  return (
    <div className="toolbar" role="group" aria-label="Text formatting">
      <span className="block-select">
        <select
          aria-label="Paragraph style"
          value={
            editor.isActive('heading')
              ? String(editor.getAttributes('heading').level)
              : '0'
          }
          onChange={(e) => {
            const level = Number(e.target.value) as 1 | 2 | 3
            if (level) editor.chain().focus().setHeading({ level }).run()
            else editor.chain().focus().setParagraph().run()
          }}
        >
          <option value="0">Paragraph</option>
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <option key={n} value={n}>
              Heading {n}
            </option>
          ))}
        </select>
        <ChevronDown size={12} />
      </span>
      <i className="divider" />
      {buttons.map(({ label, Icon, active, run }, i) => (
        <span className="tool-slot" key={label}>
          {i === 2 && <i className="divider" />}
          <button
            className={'icon-button' + (active ? ' active' : '')}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={active}
            onMouseDown={(e) => e.preventDefault()}
            onClick={run}
          >
            <Icon size={16} />
          </button>
        </span>
      ))}
      <i className="divider" />
      <button
        aria-label="Edit Markdown"
        title="Edit Markdown"
        className="icon-button"
        onClick={source}
      >
        <CodeXml size={16} />
      </button>
      <span className="spacer" />
      <button
        className="icon-button"
        aria-label="Undo"
        title="Undo"
        disabled={!editor.can().undo()}
        onClick={() => editor.chain().focus().undo().run()}
      >
        <Undo2 size={15} />
      </button>
      <button
        className="icon-button"
        aria-label="Redo"
        title="Redo"
        disabled={!editor.can().redo()}
        onClick={() => editor.chain().focus().redo().run()}
      >
        <Redo2 size={15} />
      </button>
    </div>
  )
}

interface StudioProps {
  draft: Draft
  update: (change: Partial<Draft>) => void
  add: (d: Draft) => void
  saved: boolean
}
export default function Studio({ draft, update, add, saved }: StudioProps) {
  const [focus, setFocus] = useState(false)
  const [exportsOpen, setExportsOpen] = useState(false)
  const [source, setSource] = useState<string | null>(null)
  const [proposal, setProposal] = useState<Draft | null>(null)
  const pop = useRef<HTMLDivElement>(null)
  const editor = useEditor({
    extensions,
    content: clean(draft.html),
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        'aria-label': 'Document body',
        role: 'textbox',
        'aria-multiline': 'true',
        'data-placeholder': 'Start writing here…',
      },
    },
    onUpdate: ({ editor }) => update({ html: editor.getHTML() }),
  })
  useEffect(() => {
    if (!exportsOpen && !focus) return
    function click(e: PointerEvent) {
      if (!pop.current?.contains(e.target as Node)) setExportsOpen(false)
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setExportsOpen(false)
        setFocus(false)
      }
    }
    window.addEventListener('pointerdown', click)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', click)
      window.removeEventListener('keydown', key)
    }
  }, [exportsOpen, focus])
  if (!editor) return null
  const title = draft.title.trim() || 'Untitled document'
  const words = editor.getText().trim().split(/\s+/).filter(Boolean).length
  function exportDocument(kind: string) {
    if (!editor) return
    setExportsOpen(false)
    const filename =
      title
        .replace(/[^\p{L}\p{N} ._-]/gu, '')
        .trim()
        .slice(0, 120) || 'Document'
    if (kind === 'pdf') {
      const oldTitle = document.title
      document.title = title
      window.addEventListener(
        'afterprint',
        () => {
          document.title = oldTitle
        },
        { once: true },
      )
      window.print()
    } else if (kind === 'md')
      download(
        filename + '.md',
        '# ' + title + '\n\n' + editor.getMarkdown(),
        'text/markdown;charset=utf-8',
      )
    else
      download(
        filename + '.html',
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' +
          escapeHtml(title) +
          '</title><style>body{font:18px/1.65 Georgia,serif;max-width:44em;margin:3em auto;padding:0 1em}blockquote{border-left:3px solid #8a74b5;padding-left:1em}table{border-collapse:collapse}td,th{border:1px solid #aaa;padding:.4em}</style></head><body><h1>' +
          escapeHtml(title) +
          '</h1>' +
          clean(editor.getHTML()) +
          '</body></html>',
        'text/html;charset=utf-8',
      )
  }
  return (
    <div className={'studio-grid' + (focus ? ' focus' : '')}>
      <Assistant
        document={draft}
        getMarkdown={() => editor.getMarkdown()}
        onResult={(text, format, mode) => {
          const result = markdownDraft(
            text,
            format,
            mode === 'refine' ? title : 'Untitled document',
          )
          if (mode === 'compose') add(result)
          else setProposal(result)
        }}
      />
      <section className="editor panel" aria-label="Document editor">
        <div className="editor-heading">
          <div className="editor-label">
            <FileText size={18} />
            <h2>Document editor</h2>
          </div>
          <div className="editor-actions">
            <button
              className="icon-button focus-toggle"
              title={focus ? 'Exit focus mode' : 'Focus mode'}
              aria-label={focus ? 'Exit focus mode' : 'Focus mode'}
              onClick={() => setFocus(!focus)}
            >
              {focus ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            <div className="export-wrap" ref={pop}>
              <button
                className="export"
                aria-expanded={exportsOpen}
                onClick={() => setExportsOpen(!exportsOpen)}
              >
                <Download size={15} />
                Export
                <ChevronDown size={13} />
              </button>
              {exportsOpen && (
                <div className="export-menu">
                  <button onClick={() => exportDocument('pdf')}>
                    <Printer />
                    Print / Save PDF
                  </button>
                  <button onClick={() => exportDocument('md')}>
                    <FileDown />
                    Markdown (.md)
                  </button>
                  <button onClick={() => exportDocument('html')}>
                    <CodeXml />
                    HTML (.html)
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        <Toolbar
          editor={editor}
          source={() => setSource(editor.getMarkdown())}
        />
        <div className="paper">
          <div className="paper-type">
            <span />
            {draft.format}
          </div>
          <textarea
            className="doc-title"
            rows={1}
            aria-label="Document title"
            placeholder="Untitled document"
            value={draft.title}
            onChange={(e) =>
              update({ title: e.target.value.replace(/\n/g, ' ') })
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                editor.commands.focus('start')
              }
            }}
          />
          <h1 className="print-title">{title}</h1>
          <EditorContent editor={editor} />
        </div>
        <div className="editor-footer">
          <span>
            {words.toLocaleString()} {words === 1 ? 'word' : 'words'}
            <i /> {Math.max(1, Math.ceil(words / 220))} min read
          </span>
          <span>
            {saved && <Check size={13} />}{' '}
            {saved ? 'Saved locally' : 'Unable to save locally'}
          </span>
        </div>
      </section>
      {source !== null && (
        <Dialog title="Edit Markdown" wide close={() => setSource(null)}>
          <label className="field">
            <span>Document body</span>
            <textarea
              className="source"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
          </label>
          <div className="dialog-actions">
            <button className="secondary" onClick={() => setSource(null)}>
              Cancel
            </button>
            <button
              className="primary"
              onClick={() => {
                const doc = markdownDraft(
                  '# Body\n\n' + source,
                  draft.format,
                  title,
                )
                editor.commands.setContent(doc.html)
                setSource(null)
              }}
            >
              Apply changes
            </button>
          </div>
        </Dialog>
      )}
      {proposal && (
        <Dialog title="Review revision" wide close={() => setProposal(null)}>
          <p>
            Your current draft stays available while you review the suggested
            revision.
          </p>
          <article className="revision">
            <h2>{proposal.title}</h2>
            <div dangerouslySetInnerHTML={{ __html: clean(proposal.html) }} />
          </article>
          <div className="dialog-actions">
            <button className="secondary" onClick={() => setProposal(null)}>
              Discard
            </button>
            <button className="primary" onClick={() => add(proposal)}>
              Save as new draft
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  BookOpen,
  ChevronDown,
  Cloud,
  LoaderCircle,
  PenLine,
  SlidersHorizontal,
  Sparkles,
  WandSparkles,
  Feather,
} from 'lucide-react'
import { formats, tones, type WritingRequest } from '../shared/writing'
import { Select, Dialog } from './controls'
import type { Draft } from './documents'

let sessionKey = ''
let sessionModel = ''

interface Props {
  document: Draft
  getMarkdown: () => string
  onResult: (
    markdown: string,
    format: string,
    mode: WritingRequest['mode'],
  ) => void
}
export default function Assistant({
  document: draft,
  getMarkdown,
  onResult,
}: Props) {
  const [mode, setMode] = useState<WritingRequest['mode']>('compose')
  const [briefs, setBriefs] = useState({ compose: '', refine: '' })
  const [format, setFormat] = useState('General writing')
  const [custom, setCustom] = useState('')
  const [tone, setTone] = useState(tones[0])
  const [audience, setAudience] = useState('')
  const [options, setOptions] = useState(false)
  const [models, setModels] = useState<string[]>([])
  const [model, setModel] = useState('')
  const [nonWritingModels, setNonWritingModels] = useState<string[]>([])
  const [catalogUnavailable, setCatalogUnavailable] = useState(false)
  const [configured, setConfigured] = useState(false)
  const [key, setKey] = useState(sessionKey)
  const [keyInput, setKeyInput] = useState('')
  const [connect, setConnect] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => {
    const ac = new AbortController()
    fetch('/api/config', { signal: ac.signal })
      .then((r) => {
        if (!r.ok) throw Error()
        return r.json()
      })
      .then((data) => {
        setModels(data.models)
        const unavailable: string[] = data.nonWritingModels ?? []
        setNonWritingModels(unavailable)
        setCatalogUnavailable(!!data.catalogUnavailable)
        const available = data.models.filter(
          (id: string) => !unavailable.includes(id),
        )
        setModel(
          available.includes(sessionModel) ? sessionModel : available[0] || '',
        )
        setConfigured(data.configured)
      })
      .catch(() => {
        if (!ac.signal.aborted)
          setError(
            'Could not load the service configuration. Refresh to retry.',
          )
      })
    return () => {
      ac.abort()
      controller.current?.abort()
    }
  }, [])
  const previousId = useRef(draft.id)
  useEffect(() => {
    if (previousId.current !== draft.id) {
      controller.current?.abort()
      setError('')
      previousId.current = draft.id
    }
  }, [draft.id])
  async function generate(e: FormEvent) {
    e.preventDefault()
    setError('')
    const text = getMarkdown()
    if (mode === 'refine' && !text.trim()) {
      setError('Write or import a draft in the editor first.')
      return
    }
    if (mode === 'refine' && text.length + draft.title.length > 159990) {
      setError(
        'Shorten the draft to fewer than 160,000 characters before refining.',
      )
      return
    }
    if (!configured && !key) {
      setConnect(true)
      return
    }
    const ac = new AbortController()
    controller.current = ac
    setBusy(true)
    const selectedFormat = format === 'Custom' ? custom.trim() : format
    const request: WritingRequest = {
      mode,
      format: selectedFormat,
      tone,
      audience,
      prompt: briefs[mode].trim(),
      model,
      draft: mode === 'refine' ? '# ' + draft.title + '\n\n' + text : '',
    }
    try {
      const res = await fetch('/api/write', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(key ? { 'x-ollama-key': key } : {}),
        },
        body: JSON.stringify(request),
        signal: ac.signal,
      })
      const result = await res.json()
      if (!res.ok)
        throw new Error(result.error || 'Generation failed. Try again.')
      if (!ac.signal.aborted) onResult(result.markdown, selectedFormat, mode)
    } catch (ex) {
      if (!ac.signal.aborted)
        setError(
          ex instanceof Error ? ex.message : 'Could not reach the server.',
        )
    } finally {
      if (controller.current === ac) {
        setBusy(false)
        controller.current = null
      }
    }
  }
  function switchMode(value: WritingRequest['mode']) {
    setMode(value)
    setError('')
    if (value === 'refine') {
      setFormat(formats.includes(draft.format) ? draft.format : 'Custom')
      setCustom(draft.format)
    }
  }
  return (
    <aside className="assistant panel">
      <div className="panel-heading">
        <span className="assistant-icon">
          <Sparkles size={19} />
        </span>
        <h2>Writing assistant</h2>
      </div>
      <form onSubmit={generate} className="assistant-form">
        <fieldset disabled={busy}>
          <div className="segment">
            {(['compose', 'refine'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => switchMode(m)}
                className={mode === m ? 'chosen' : ''}
              >
                {m === 'compose' ? (
                  <Feather size={15} />
                ) : (
                  <WandSparkles size={15} />
                )}{' '}
                {m === 'compose' ? 'Compose' : 'Refine'}
              </button>
            ))}
          </div>
          <label className="field">
            <span>
              {mode === 'compose' ? 'Writing brief' : 'Revision brief'}
            </span>
            <textarea
              required
              maxLength={12000}
              value={briefs[mode]}
              onChange={(e) => setBriefs({ ...briefs, [mode]: e.target.value })}
              placeholder={
                mode === 'compose'
                  ? 'What would you like to write? Describe your topic, ideas, or goal…'
                  : 'How would you like to improve the current draft?'
              }
            />
          </label>
          <label className="field">
            <span>Document format</span>
            <Select
              label="Document format"
              value={format}
              options={formats}
              onChange={setFormat}
              icon={<BookOpen size={16} />}
            />
          </label>
          {format === 'Custom' && (
            <label className="field">
              <span>Custom format</span>
              <input
                required
                maxLength={100}
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                placeholder="e.g. Grant proposal"
              />
            </label>
          )}
          <label className="field">
            <span>Tone</span>
            <Select
              label="Tone"
              value={tone}
              options={tones}
              onChange={setTone}
              icon={<PenLine size={16} />}
            />
          </label>
          <label className="field">
            <span>Model</span>
            <Select
              label="Model"
              options={models}
              value={model}
              unavailable={nonWritingModels}
              placeholder={error ? 'Models unavailable' : 'Loading models…'}
              onChange={(id) => {
                sessionModel = id
                setModel(id)
              }}
              icon={<Cloud size={16} />}
            />
            {catalogUnavailable && (
              <small role="status">
                Ollama’s catalog is temporarily unavailable. Showing the last
                known models.
              </small>
            )}
          </label>
          <button
            type="button"
            className="more"
            aria-expanded={options}
            onClick={() => setOptions(!options)}
          >
            <SlidersHorizontal size={15} />
            More options
            <ChevronDown size={14} className={options ? 'up' : ''} />
          </button>
          {options && (
            <div className="advanced">
              <label className="field">
                <span>Audience</span>
                <input
                  maxLength={300}
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                  placeholder="Who will read this?"
                />
              </label>
              <button
                type="button"
                className="text-button"
                onClick={() => setConnect(true)}
              >
                Connection settings
              </button>
            </div>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {busy ? (
          <button
            type="button"
            className="primary generate"
            onClick={() => controller.current?.abort()}
          >
            <LoaderCircle className="spin" size={16} />
            Cancel generation
          </button>
        ) : (
          <button className="primary generate" type="submit" disabled={!model}>
            <Sparkles size={16} />
            {mode === 'compose' ? 'Generate draft' : 'Refine draft'}
          </button>
        )}
        <div className="provider">
          <Cloud size={14} />
          Powered by Ollama Cloud
        </div>
      </form>
      {connect && (
        <Dialog
          title="Ollama connection"
          close={() => {
            setKeyInput('')
            setConnect(false)
          }}
        >
          <p>
            {configured
              ? 'A server key is configured. You can supply your own key for this session.'
              : 'Enter an Ollama Cloud API key to generate and refine drafts. Your key stays in memory until you reload this page.'}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              sessionKey = keyInput.trim()
              setKey(sessionKey)
              setKeyInput('')
              setConnect(false)
              setError('')
            }}
          >
            <label className="field">
              <span>API key</span>
              <input
                autoFocus
                type="password"
                autoComplete="off"
                required={!configured}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
              />
            </label>
            <div className="dialog-actions">
              <a
                href="https://ollama.com/settings/keys"
                target="_blank"
                rel="noreferrer"
              >
                Get an API key
              </a>
              <button className="primary">Save connection</button>
            </div>
          </form>
        </Dialog>
      )}
    </aside>
  )
}

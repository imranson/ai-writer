import DOMPurify from 'dompurify'

export interface Draft {
  id: string
  title: string
  html: string
  format: string
  updated: number
}

const prefix = 'folio.document.v1.'
export const currentKey = 'folio.current.v1'
export const clean = (html: string) =>
  DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'strong',
      'b',
      'i',
      'em',
      'u',
      's',
      'ul',
      'ol',
      'li',
      'blockquote',
      'code',
      'pre',
      'a',
      'br',
      'hr',
      'table',
      'thead',
      'tbody',
      'tr',
      'td',
      'th',
    ],
    ALLOWED_ATTR: ['href', 'start', 'colspan', 'rowspan'],
  })
export function freshDraft(format = 'General writing'): Draft {
  return {
    id: crypto.randomUUID(),
    title: 'Untitled document',
    format,
    html: '<p></p>',
    updated: Date.now(),
  }
}
function sample(): Draft {
  return {
    ...freshDraft('Personal essay'),
    title: 'The art of paying attention',
    html: '<p>Some of the best ideas begin with a small act of noticing. A sentence overheard on the train. The way afternoon light moves across a kitchen wall. A question that lingers long after a conversation ends.</p><h2>A slower way of seeing</h2><p>Attention is a practice we can return to. It asks us to pause long enough to see what familiarity usually hides, and to give ordinary things a second look.</p><blockquote><p>Before we can put something into words, we have to notice it.</p></blockquote><h2>Keeping a record</h2><p>I keep a small notebook for these moments. Most entries are only a line or two. Read together, they begin to show me what I have been thinking about all along.</p>',
  }
}
export function readLibrary(): {
  docs: Draft[]
  current: string
  failed: boolean
} {
  const docs: Draft[] = []
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue
      try {
        const d = JSON.parse(localStorage.getItem(key) || 'null')
        if (
          d &&
          d.id === key.slice(prefix.length) &&
          typeof d.html === 'string' &&
          typeof d.title === 'string' &&
          typeof d.format === 'string' &&
          Number.isFinite(d.updated)
        )
          docs.push(d)
      } catch {
        /* A malformed entry should not hide other drafts. */
      }
    }
    docs.sort((a, b) => b.updated - a.updated)
    if (!docs.length) {
      docs.push(sample())
      persist(docs[0])
    }
    const recent = localStorage.getItem(currentKey)
    return {
      docs,
      current: docs.find((d) => d.id === recent)?.id ?? docs[0].id,
      failed: false,
    }
  } catch {
    if (!docs.length) docs.push(sample())
    return { docs, current: docs[0].id, failed: true }
  }
}
export function persist(draft: Draft) {
  localStorage.setItem(prefix + draft.id, JSON.stringify(draft))
}
export function download(name: string, value: string, type: string) {
  const url = URL.createObjectURL(new Blob([value], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
export function escapeHtml(value: string) {
  const e = document.createElement('span')
  e.textContent = value
  return e.innerHTML
}
export function splitTitle(markdown: string, fallback: string) {
  const match = markdown.trim().match(/^#\s+([^\n]+)(?:\n|$)/)
  return {
    title: match?.[1].trim() || fallback,
    body: match ? markdown.trim().slice(match[0].length).trimStart() : markdown,
  }
}

import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TableKit } from '@tiptap/extension-table'
import { clean, freshDraft, splitTitle, type Draft } from './documents'

export const extensions = [
  StarterKit.configure({ link: { openOnClick: false } }),
  Markdown,
  TableKit,
]
export function markdownDraft(
  text: string,
  format: string,
  fallback: string,
): Draft {
  const { title, body } = splitTitle(text, fallback)
  const converter = new Editor({
    extensions,
    content: body,
    contentType: 'markdown',
  })
  try {
    return { ...freshDraft(format), title, html: clean(converter.getHTML()) }
  } finally {
    converter.destroy()
  }
}
export function htmlDraft(text: string, fallback: string): Draft {
  const doc = new DOMParser().parseFromString(clean(text), 'text/html')
  const heading = doc.body.firstElementChild
  const title = heading?.tagName === 'H1' ? heading.textContent : fallback
  if (heading?.tagName === 'H1') heading.remove()
  return { ...freshDraft(), title: title || fallback, html: doc.body.innerHTML }
}

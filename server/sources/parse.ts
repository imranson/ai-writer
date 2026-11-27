import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

/** Extract plain text from an uploaded file. Throws for unsupported types. */
export async function extractFileText(name: string, bytes: Uint8Array): Promise<string> {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new Error(`${name} is larger than 20 MB`);
  switch (ext) {
    case 'pdf': {
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      const { text } = await extractText(pdf, { mergePages: false });
      const pages = Array.isArray(text) ? text : [text];
      const out = pages.map((p) => p.trim()).join('\n\n').trim();
      if (!out) throw new Error(`${name}: no extractable text (scanned PDFs need OCR first)`);
      return out;
    }
    case 'docx': {
      const r = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
      return r.value.replace(/\n{3,}/g, '\n\n').trim();
    }
    case 'html':
    case 'htm':
      return htmlToText(new TextDecoder().decode(bytes));
    case 'txt':
    case 'md':
    case 'markdown':
    case 'csv':
    case 'tsv':
    case 'json':
    case 'tex':
    case 'bib':
      return new TextDecoder().decode(bytes).trim();
    default:
      throw new Error(`${name}: unsupported file type .${ext} (use PDF, DOCX, TXT, MD, HTML, CSV, TEX)`);
  }
}

/** Turns an uploaded file into plain text for use as reference material. */
import path from 'node:path';

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

const TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.tex', '.bib', '.rst', '.org', '.xml', '.yaml', '.yml', '.srt', '.vtt']);

export class ExtractError extends Error {}

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|header|footer|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function extractText(filename: string, data: Uint8Array): Promise<string> {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.pdf') {
    const { extractText: pdfText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(data);
    const { text } = await pdfText(pdf, { mergePages: true });
    const out = tidy(Array.isArray(text) ? text.join('\n\n') : text);
    if (!out) throw new ExtractError('No text found in this PDF (it may be a scanned image).');
    return out;
  }
  if (ext === '.docx') {
    const mammoth = await import('mammoth');
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(data) });
    return tidy(value);
  }
  if (ext === '.html' || ext === '.htm') return tidy(htmlToText(new TextDecoder().decode(data)));
  if (TEXT_EXT.has(ext) || ext === '') {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(data);
    if (/\u0000/.test(text.slice(0, 2000))) throw new ExtractError('This looks like a binary file.');
    return tidy(text);
  }
  throw new ExtractError(`Unsupported file type "${ext}". Use PDF, DOCX, TXT, Markdown, HTML or CSV.`);
}

import sanitizeHtml from 'sanitize-html';
import { DEFAULT_MODEL, DEFAULT_PAGE_LIMIT, FORMATS, STYLES } from '../src/lib/config';
import type { GenerateRequest, GenerateResponse } from '../src/lib/types';

function cleanHtml(html: string) {
  return sanitizeHtml(html, {
    allowedTags: ['h1', 'h2', 'h3', 'h4', 'p', 'br', 'hr', 'strong', 'em', 'u', 's', 'ul', 'ol', 'li', 'blockquote', 'cite', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'section', 'article', 'header', 'footer', 'span', 'small', 'sup', 'sub'],
    allowedAttributes: { '*': ['class'], a: ['href', 'title', 'target', 'rel'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: { a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }) },
  });
}

function cleanCss(css: string) {
  return css
    .replace(/<style[^>]*>|<\/style>/gi, '')
    .replace(/@import[^;]+;?/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/url\s*\([^)]*\)/gi, '')
    .replace(/javascript\s*:/gi, '')
    .slice(0, 50_000);
}

function extractJson(text: string): GenerateResponse {
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('The model returned an invalid document. Please try again.');
  const result = JSON.parse(cleaned.slice(start, end + 1)) as Partial<GenerateResponse>;
  if (!result.html || !result.title) throw new Error('The model response was incomplete. Please try again.');
  return {
    title: String(result.title).slice(0, 180),
    html: cleanHtml(String(result.html)),
    css: cleanCss(String(result.css || '')),
    summary: String(result.summary || 'Your document is ready.').slice(0, 500),
  };
}

function buildPrompt(input: GenerateRequest) {
  const format = FORMATS.find((item) => item.id === input.format) || FORMATS[0];
  const style = STYLES.find((item) => item.id === input.style) || STYLES[0];
  const maxPages = Math.min(Math.max(input.pageLimit || DEFAULT_PAGE_LIMIT, 1), 30);
  const mode = input.mode === 'refine' ? 'Refine and improve the supplied draft while preserving its accurate facts and intent.' : 'Create an original, complete document from the brief.';
  return `${mode}

DOCUMENT FORMAT: ${format.name}
FORMAT GUIDANCE: ${format.guidance}
VISUAL DIRECTION: ${style.prompt}
${input.customStyle ? `ADDITIONAL VISUAL DIRECTION: ${input.customStyle}` : ''}
MAXIMUM LENGTH: ${maxPages} A4 page${maxPages === 1 ? '' : 's'}. Aim for approximately ${Math.min(maxPages * 450, 12000)} words or fewer and make the content feel complete, not truncated.

USER BRIEF:
${input.prompt}

${input.sourceDraft ? `SOURCE DRAFT:\n${input.sourceDraft.slice(0, 80_000)}` : ''}
${input.currentDocument ? `CURRENT HTML:\n${input.currentDocument.html.slice(0, 80_000)}\n\nCURRENT CSS:\n${input.currentDocument.css.slice(0, 30_000)}` : ''}

Return only a JSON object with title, html, css, and summary.
The html must contain only the document content, never <html>, <head>, <body>, <style>, <script>, iframe, or external assets. Use semantic headings, paragraphs, lists, tables, and class names.
The css must style the supplied HTML under the .document scope. Use screen-safe fonts and include sensible @media print rules. Do not set a fixed height. Keep the result easy to edit.
Do not fabricate sources, quotations, personal experience, qualifications, or research findings. Clearly identify placeholders that need user details.`;
}

export async function generateDocument(input: GenerateRequest): Promise<GenerateResponse> {
  const apiKey = process.env.OLLAMA_API_KEY;
  if (!apiKey) throw new Error('OLLAMA_NOT_CONFIGURED');
  const model = input.model || process.env.OLLAMA_MODEL || DEFAULT_MODEL;
  const response = await fetch(`${process.env.OLLAMA_BASE_URL || 'https://ollama.com'}/v1/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: 'You are Forme, an expert writer, editor, and document designer. You produce polished, truthful, useful writing and elegant editable HTML/CSS. Always return valid JSON matching the requested schema.' },
        { role: 'user', content: buildPrompt(input) },
      ],
      response_format: { type: 'json_object' },
      max_tokens: Math.min(16000, Math.max(3000, input.pageLimit * 1100)),
      temperature: 0.65,
      stream: false,
    }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error('Ollama Cloud error:', response.status, detail.slice(0, 500));
    throw new Error(response.status === 401 ? 'OLLAMA_AUTH' : response.status === 429 ? 'OLLAMA_RATE_LIMIT' : 'OLLAMA_UNAVAILABLE');
  }
  const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error('The model returned an empty response. Please try again.');
  return extractJson(content);
}

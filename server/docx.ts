/** Markdown → Word (.docx), covering what the writer produces: headings, lists, tables, quotes, code, links. */
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type ParagraphChild,
} from 'docx';
import { marked, type Token, type Tokens } from 'marked';

interface RunStyle {
  bold?: boolean;
  italics?: boolean;
  code?: boolean;
  strike?: boolean;
  link?: boolean;
}

type Block = Paragraph | Table;

const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

function decode(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function run(text: string, s: RunStyle): TextRun {
  return new TextRun({
    text: decode(text),
    bold: s.bold,
    italics: s.italics,
    strike: s.strike,
    font: s.code ? 'Consolas' : undefined,
    style: s.link ? 'Hyperlink' : undefined,
  });
}

function inline(tokens: Token[] | undefined, s: RunStyle = {}): ParagraphChild[] {
  const out: ParagraphChild[] = [];
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'strong':
        out.push(...inline((t as Tokens.Strong).tokens, { ...s, bold: true }));
        break;
      case 'em':
        out.push(...inline((t as Tokens.Em).tokens, { ...s, italics: true }));
        break;
      case 'del':
        out.push(...inline((t as Tokens.Del).tokens, { ...s, strike: true }));
        break;
      case 'codespan':
        out.push(run((t as Tokens.Codespan).text, { ...s, code: true }));
        break;
      case 'br':
        out.push(new TextRun({ text: '', break: 1 }));
        break;
      case 'link': {
        const l = t as Tokens.Link;
        if (/^(https?:|mailto:)/i.test(l.href)) {
          const children = inline(l.tokens, { ...s, link: true }).filter((c): c is TextRun => c instanceof TextRun);
          out.push(new ExternalHyperlink({ link: l.href, children: children.length ? children : [run(l.text, { ...s, link: true })] }));
        } else out.push(...inline(l.tokens, s));
        break;
      }
      case 'text': {
        const tt = t as Tokens.Text;
        if (tt.tokens?.length) out.push(...inline(tt.tokens, s));
        else out.push(run(tt.text, s));
        break;
      }
      case 'escape':
        out.push(run((t as Tokens.Escape).text, s));
        break;
      case 'html':
        out.push(run((t as Tokens.HTML).text.replace(/<[^>]+>/g, ''), s));
        break;
      default:
        if ('text' in t && typeof t.text === 'string') out.push(run(t.text, s));
    }
  }
  return out;
}

function blocks(tokens: Token[], ctx: { listInstance: number }, depth = 0, quote = false): Block[] {
  const out: Block[] = [];
  for (const t of tokens) {
    switch (t.type) {
      case 'heading': {
        const h = t as Tokens.Heading;
        out.push(new Paragraph({ heading: HEADINGS[Math.min(h.depth, 6) - 1], children: inline(h.tokens) }));
        break;
      }
      case 'paragraph':
        out.push(
          new Paragraph({
            children: inline((t as Tokens.Paragraph).tokens, quote ? { italics: true } : {}),
            indent: quote ? { left: 720 } : undefined,
            spacing: { after: 160 },
          }),
        );
        break;
      case 'text': {
        // Tight list items contain bare text tokens.
        const tt = t as Tokens.Text;
        out.push(new Paragraph({ children: tt.tokens ? inline(tt.tokens) : [run(tt.text, {})] }));
        break;
      }
      case 'list': {
        const l = t as Tokens.List;
        const instance = ++ctx.listInstance;
        for (const item of l.items) {
          const [first, ...rest] = item.tokens;
          const firstInline = first && (first.type === 'text' || first.type === 'paragraph') ? (first as Tokens.Text).tokens : undefined;
          const prefix = item.task ? [new TextRun({ text: item.checked ? '☑ ' : '☐ ' })] : [];
          const children = [...prefix, ...(firstInline ? inline(firstInline) : first ? [run((first as Tokens.Generic).raw ?? '', {})] : [])];
          out.push(
            new Paragraph({
              children,
              ...(l.ordered ? { numbering: { reference: 'numbered', level: Math.min(depth, 5), instance } } : { bullet: { level: Math.min(depth, 5) } }),
              spacing: { after: 60 },
            }),
          );
          const remaining = firstInline ? rest : item.tokens;
          if (remaining.length) out.push(...blocks(remaining, ctx, depth + 1, quote));
        }
        break;
      }
      case 'blockquote':
        out.push(...blocks((t as Tokens.Blockquote).tokens, ctx, depth, true));
        break;
      case 'code':
        for (const line of (t as Tokens.Code).text.split('\n')) {
          out.push(
            new Paragraph({
              children: [new TextRun({ text: line || ' ', font: 'Consolas', size: 19 })],
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F4F6' },
              spacing: { after: 0 },
            }),
          );
        }
        out.push(new Paragraph({ children: [] }));
        break;
      case 'hr':
        out.push(new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'BBBBBB', space: 1 } }, spacing: { after: 200 } }));
        break;
      case 'table': {
        const tb = t as Tokens.Table;
        const cell = (c: Tokens.TableCell, header: boolean) =>
          new TableCell({
            children: [new Paragraph({ children: inline(c.tokens, header ? { bold: true } : {}), alignment: c.align === 'center' ? AlignmentType.CENTER : c.align === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT })],
            shading: header ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F4F6' } : undefined,
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
          });
        out.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [new TableRow({ tableHeader: true, children: tb.header.map((c) => cell(c, true)) }), ...tb.rows.map((r) => new TableRow({ children: r.map((c) => cell(c, false)) }))],
          }),
        );
        out.push(new Paragraph({ children: [] }));
        break;
      }
      case 'html': {
        const text = (t as Tokens.HTML).text.replace(/<[^>]+>/g, '').trim();
        if (text) out.push(new Paragraph({ children: [run(text, {})] }));
        break;
      }
      case 'space':
      default:
        break;
    }
  }
  return out;
}

export async function markdownToDocx(markdown: string, title: string): Promise<Buffer> {
  const tokens = marked.lexer(markdown, { gfm: true, breaks: true });
  const children = blocks(tokens, { listInstance: 0 });
  const doc = new Document({
    title,
    creator: 'AI Writer',
    styles: {
      default: { document: { run: { font: 'Calibri', size: 22 }, paragraph: { spacing: { line: 288 } } } },
      paragraphStyles: [
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 36, bold: true, color: '111827' }, paragraph: { spacing: { before: 240, after: 160 } } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 28, bold: true, color: '1F2937' }, paragraph: { spacing: { before: 280, after: 120 } } },
        { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 24, bold: true, color: '374151' }, paragraph: { spacing: { before: 200, after: 80 } } },
        { id: 'Heading4', name: 'Heading 4', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 22, bold: true, italics: true }, paragraph: { spacing: { before: 160, after: 60 } } },
      ],
    },
    numbering: {
      config: [
        {
          reference: 'numbered',
          levels: [0, 1, 2, 3, 4, 5].map((level) => ({
            level,
            format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level % 3],
            text: `%${level + 1}.`,
            alignment: AlignmentType.START,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    sections: [{ properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children }],
  });
  return Packer.toBuffer(doc);
}

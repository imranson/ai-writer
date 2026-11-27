import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { marked, type Token, type Tokens } from 'marked';

type Inline = TextRun | ExternalHyperlink;

interface Fmt {
  bold?: boolean;
  italics?: boolean;
  code?: boolean;
}

function decode(s: string) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function inline(tokens: Token[] | undefined, fmt: Fmt = {}): Inline[] {
  const out: Inline[] = [];
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'strong':
        out.push(...inline((t as Tokens.Strong).tokens, { ...fmt, bold: true }));
        break;
      case 'em':
        out.push(...inline((t as Tokens.Em).tokens, { ...fmt, italics: true }));
        break;
      case 'codespan':
        out.push(new TextRun({ text: decode((t as Tokens.Codespan).text), font: 'Consolas', bold: fmt.bold, italics: fmt.italics }));
        break;
      case 'link': {
        const l = t as Tokens.Link;
        out.push(new ExternalHyperlink({ link: l.href, children: [new TextRun({ text: decode(l.text), style: 'Hyperlink' })] }));
        break;
      }
      case 'br':
        out.push(new TextRun({ text: '', break: 1 }));
        break;
      case 'text': {
        const tt = t as Tokens.Text;
        if (tt.tokens?.length) out.push(...inline(tt.tokens, fmt));
        else out.push(new TextRun({ text: decode(tt.text), bold: fmt.bold, italics: fmt.italics }));
        break;
      }
      default:
        if ('text' in t && typeof t.text === 'string') out.push(new TextRun({ text: decode(t.text), bold: fmt.bold, italics: fmt.italics }));
    }
  }
  return out;
}

const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

function blocks(tokens: Token[], depth = 0): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  for (const t of tokens) {
    switch (t.type) {
      case 'heading': {
        const h = t as Tokens.Heading;
        out.push(new Paragraph({ heading: HEADINGS[Math.min(h.depth, 6) - 1], children: inline(h.tokens) }));
        break;
      }
      case 'paragraph':
        out.push(new Paragraph({ children: inline((t as Tokens.Paragraph).tokens), spacing: { after: 120 } }));
        break;
      case 'list': {
        const l = t as Tokens.List;
        for (const item of l.items) {
          const [first, ...rest] = item.tokens;
          const firstInline = first && (first.type === 'text' || first.type === 'paragraph') ? inline((first as Tokens.Text).tokens ?? [first]) : [];
          out.push(
            new Paragraph({
              children: firstInline,
              numbering: { reference: l.ordered ? 'numbered' : 'bullets', level: Math.min(depth, 3) },
            }),
          );
          const nested = first && (first.type === 'text' || first.type === 'paragraph') ? rest : item.tokens;
          out.push(...blocks(nested, depth + 1));
        }
        break;
      }
      case 'blockquote':
        for (const b of blocks((t as Tokens.Blockquote).tokens, depth)) {
          if (b instanceof Paragraph) out.push(b);
        }
        break;
      case 'table': {
        const tb = t as Tokens.Table;
        const row = (cells: Tokens.TableCell[], header: boolean) =>
          new TableRow({
            tableHeader: header,
            children: cells.map(
              (c) => new TableCell({ children: [new Paragraph({ children: inline(c.tokens, { bold: header }) })] }),
            ),
          });
        out.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [row(tb.header, true), ...tb.rows.map((r) => row(r, false))] }));
        break;
      }
      case 'hr':
        out.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '999999', space: 1 } } }));
        break;
      case 'code':
        for (const line of (t as Tokens.Code).text.split('\n')) out.push(new Paragraph({ children: [new TextRun({ text: line, font: 'Consolas' })] }));
        break;
      case 'space':
        break;
      default:
        if ('text' in t && typeof t.text === 'string' && t.text.trim()) out.push(new Paragraph({ children: [new TextRun(decode(t.text))] }));
    }
  }
  return out;
}

export async function markdownToDocx(markdown: string, bibliography: string[], title: string): Promise<Buffer> {
  const children = blocks(marked.lexer(markdown));
  if (bibliography.length) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('References')] }));
    for (const entry of bibliography) {
      const tok = marked.lexer(entry)[0];
      children.push(
        new Paragraph({
          children: tok?.type === 'paragraph' ? inline((tok as Tokens.Paragraph).tokens) : [new TextRun(entry)],
          indent: { left: 720, hanging: 720 },
          spacing: { after: 120 },
        }),
      );
    }
  }
  const doc = new Document({
    title,
    creator: 'AI Writer',
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    numbering: {
      config: [
        {
          reference: 'bullets',
          levels: [0, 1, 2, 3].map((level) => ({
            level,
            format: LevelFormat.BULLET,
            text: ['•', '◦', '▪', '•'][level],
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
        {
          reference: 'numbered',
          levels: [0, 1, 2, 3].map((level) => ({
            level,
            format: level % 2 === 0 ? LevelFormat.DECIMAL : LevelFormat.LOWER_LETTER,
            text: `%${level + 1}.`,
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    sections: [{ properties: {}, children }],
  });
  return Packer.toBuffer(doc);
}

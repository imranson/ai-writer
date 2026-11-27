import type { Author, CitationMeta, CitationStyle } from '../../shared/types.js';

/** Bibliography entries are rendered by code from verified metadata — never by the model. */

const initials = (given?: string) =>
  (given ?? '')
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((g) => `${g[0].toUpperCase()}.`)
    .join(' ');

const doiUrl = (doi?: string) => (doi ? `https://doi.org/${doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')}` : '');

function apaAuthor(a: Author) {
  return a.given ? `${a.family}, ${initials(a.given)}` : a.family;
}
function ieeeAuthor(a: Author) {
  return a.given ? `${initials(a.given)} ${a.family}` : a.family;
}

function joinList(items: string[], conj: string, oxford = true): string {
  if (items.length <= 1) return items.join('');
  if (items.length === 2) return `${items[0]} ${conj} ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}${oxford ? ',' : ''} ${conj} ${items[items.length - 1]}`;
}

function shortTitle(m: CitationMeta) {
  const t = m.title ?? m.venue ?? 'Untitled';
  return t.length > 40 ? `${t.slice(0, 40).trim()}…` : t;
}

const yr = (m: CitationMeta) => (m.year ? String(m.year) : 'n.d.');

export function inTextAuthors(m: CitationMeta, style: CitationStyle): string {
  const fam = m.authors.map((a) => a.family);
  if (fam.length === 0) return style === 'mla' ? `"${shortTitle(m)}"` : shortTitle(m);
  const and = style === 'apa' ? '&' : 'and';
  if (fam.length === 1) return fam[0];
  if (fam.length === 2) return `${fam[0]} ${and} ${fam[1]}`;
  return `${fam[0]} et al.`;
}

/** In-text citation for a group of sources cited together. `numbers` maps meta → IEEE number. */
export function formatInText(metas: CitationMeta[], style: CitationStyle, numbers: number[] = []): string {
  if (metas.length === 0 || style === 'none') return '';
  switch (style) {
    case 'ieee':
      return numbers.map((n) => `[${n}]`).join(', ');
    case 'mla':
      return `(${metas.map((m) => inTextAuthors(m, style)).join('; ')})`;
    case 'chicago':
      return `(${metas.map((m) => `${inTextAuthors(m, style)} ${yr(m)}`).join('; ')})`;
    case 'apa':
    case 'harvard':
    default:
      return `(${metas.map((m) => `${inTextAuthors(m, style)}, ${yr(m)}`).join('; ')})`;
  }
}

const pagesPart = (p?: string) => (p ? p.replace(/--?/g, '–') : '');

export function formatReference(m: CitationMeta, style: CitationStyle, n?: number): string {
  const title = m.title ?? 'Untitled';
  const doi = doiUrl(m.doi);
  const link = doi || m.url || '';
  const accessed = m.accessed ? m.accessed.slice(0, 10) : '';
  const isWeb = m.type === 'web' || (!m.doi && !!m.url && !m.volume);
  switch (style) {
    case 'ieee': {
      const authors = joinList(m.authors.map(ieeeAuthor), 'and', true);
      const parts = [
        authors ? `${authors},` : '',
        `"${title},"`,
        m.venue ? `*${m.venue}*,` : '',
        m.volume ? `vol. ${m.volume},` : '',
        m.issue ? `no. ${m.issue},` : '',
        m.pages ? `pp. ${pagesPart(m.pages)},` : '',
        `${yr(m)}${doi ? ',' : '.'}`,
        doi ? `doi: ${m.doi}.` : '',
        !doi && m.url ? `[Online]. Available: ${m.url}${accessed ? ` (accessed ${accessed})` : ''}` : '',
      ];
      return `[${n ?? '?'}] ${parts.filter(Boolean).join(' ')}`;
    }
    case 'mla': {
      const a = m.authors;
      const authors =
        a.length === 0
          ? ''
          : a.length === 1
            ? `${a[0].family}${a[0].given ? `, ${a[0].given}` : ''}. `
            : a.length === 2
              ? `${a[0].family}${a[0].given ? `, ${a[0].given}` : ''}, and ${a[1].given ? `${a[1].given} ` : ''}${a[1].family}. `
              : `${a[0].family}${a[0].given ? `, ${a[0].given}` : ''}, et al. `;
      const parts = [
        `${authors}"${title}."`,
        m.venue ? `*${m.venue}*,` : '',
        m.volume ? `vol. ${m.volume},` : '',
        m.issue ? `no. ${m.issue},` : '',
        `${yr(m)}${m.pages ? ',' : link ? ',' : '.'}`,
        m.pages ? `pp. ${pagesPart(m.pages)}${link ? ',' : '.'}` : '',
        link ? `${link.replace(/^https?:\/\//, '')}.` : '',
        isWeb && accessed ? `Accessed ${accessed}.` : '',
      ];
      return parts.filter(Boolean).join(' ');
    }
    case 'harvard': {
      const authors = joinList(m.authors.map(apaAuthor), 'and', false);
      const venueBits = [m.venue ? `*${m.venue}*` : '', m.volume ? `${m.volume}${m.issue ? `(${m.issue})` : ''}` : '', m.pages ? `pp. ${pagesPart(m.pages)}` : '']
        .filter(Boolean)
        .join(', ');
      const tail = doi ? `doi:${m.doi}.` : m.url ? `Available at: ${m.url}${accessed ? ` (Accessed: ${accessed})` : ''}.` : '';
      return `${authors ? `${authors} ` : ''}(${yr(m)}) '${title}'${venueBits ? `, ${venueBits}` : ''}. ${tail}`.trim();
    }
    case 'chicago': {
      const a = m.authors;
      const names = a.map((x, i) => (i === 0 ? `${x.family}${x.given ? `, ${x.given}` : ''}` : `${x.given ? `${x.given} ` : ''}${x.family}`));
      const authors = names.length > 10 ? `${names.slice(0, 7).join(', ')}, et al.` : joinList(names, 'and', true);
      const venue = m.venue ? ` *${m.venue}*${m.volume ? ` ${m.volume}` : ''}${m.issue ? ` (${m.issue})` : ''}${m.pages ? `: ${pagesPart(m.pages)}` : ''}.` : '';
      return `${authors ? `${authors}. ` : ''}${yr(m)}. "${title}."${venue}${link ? ` ${link}.` : ''}${isWeb && accessed && !doi ? ` Accessed ${accessed}.` : ''}`;
    }
    case 'apa':
    default: {
      const list = m.authors.map(apaAuthor);
      const authors =
        list.length === 0
          ? ''
          : list.length === 1
            ? list[0]
            : list.length <= 20
              ? `${list.slice(0, -1).join(', ')}, & ${list[list.length - 1]}`
              : `${list.slice(0, 19).join(', ')}, … ${list[list.length - 1]}`;
      const venue = m.venue ? ` *${m.venue}*${m.volume ? `, *${m.volume}*` : ''}${m.issue ? `(${m.issue})` : ''}${m.pages ? `, ${pagesPart(m.pages)}` : ''}.` : '';
      const head = authors ? `${authors} (${yr(m)}). ${title}.` : `${title}. (${yr(m)}).`;
      return `${head}${venue}${link ? ` ${link}` : ''}`;
    }
  }
}

export function sortKey(m: CitationMeta): string {
  return `${m.authors[0]?.family ?? m.title ?? ''} ${m.year ?? ''}`.toLowerCase();
}

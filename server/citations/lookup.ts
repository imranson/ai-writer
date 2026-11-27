import type { Author, CitationMeta } from '../../shared/types.js';
import { tokenize } from '../text/match.js';

/** Bibliographic verification against Crossref and OpenAlex (real, existing works only). */

export interface LookupConfig {
  contactEmail?: string;
  openAlexKey?: string;
}

function ua(cfg: LookupConfig) {
  return `ai-writer/1.0${cfg.contactEmail ? ` (mailto:${cfg.contactEmail})` : ''}`;
}

export function normalizeDoi(input: string): string | null {
  const m = /10\.\d{4,9}\/[^\s"'<>]+/i.exec(input.trim());
  return m ? m[0].replace(/[.,;)\]]+$/, '') : null;
}

export function findDoiInText(text: string): string | null {
  return normalizeDoi(text.slice(0, 20_000));
}

function stripTags(s: string) {
  return s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

interface CrossrefWork {
  DOI?: string;
  title?: string[];
  author?: { given?: string; family?: string; name?: string }[];
  issued?: { 'date-parts'?: number[][] };
  published?: { 'date-parts'?: number[][] };
  'container-title'?: string[];
  volume?: string;
  issue?: string;
  page?: string;
  publisher?: string;
  URL?: string;
  abstract?: string;
  type?: string;
}

function fromCrossref(w: CrossrefWork): { meta: CitationMeta; abstract: string } {
  const year = w.issued?.['date-parts']?.[0]?.[0] ?? w.published?.['date-parts']?.[0]?.[0];
  const authors: Author[] = (w.author ?? [])
    .map((a) => (a.family ? { family: a.family, given: a.given } : a.name ? { family: a.name } : null))
    .filter((a): a is Author => !!a);
  const type: CitationMeta['type'] = w.type?.includes('book-chapter')
    ? 'chapter'
    : w.type?.includes('book')
      ? 'book'
      : w.type?.includes('report')
        ? 'report'
        : 'article';
  return {
    meta: {
      title: w.title?.[0] ? stripTags(w.title[0]) : undefined,
      authors,
      year: typeof year === 'number' ? year : undefined,
      venue: w['container-title']?.[0],
      volume: w.volume,
      issue: w.issue,
      pages: w.page,
      publisher: w.publisher,
      doi: w.DOI,
      url: w.URL,
      type,
      verifiedBy: 'crossref',
    },
    abstract: w.abstract ? stripTags(w.abstract.replace(/<jats:title>[^<]*<\/jats:title>/g, '')) : '',
  };
}

export async function crossrefByDoi(doi: string, cfg: LookupConfig): Promise<{ meta: CitationMeta; abstract: string } | null> {
  const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
    headers: { 'User-Agent': ua(cfg) },
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Crossref error ${res.status}`);
  const data = (await res.json()) as { message: CrossrefWork };
  return fromCrossref(data.message);
}

export async function crossrefSearch(query: string, rows: number, cfg: LookupConfig) {
  const url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(query)}&rows=${rows}`;
  const res = await fetch(url, { headers: { 'User-Agent': ua(cfg) }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Crossref error ${res.status}`);
  const data = (await res.json()) as { message: { items: CrossrefWork[] } };
  return data.message.items.map(fromCrossref);
}

interface OpenAlexWork {
  title?: string;
  display_name?: string;
  doi?: string;
  publication_year?: number;
  authorships?: { author?: { display_name?: string } }[];
  primary_location?: { source?: { display_name?: string }; landing_page_url?: string };
  biblio?: { volume?: string; issue?: string; first_page?: string; last_page?: string };
  abstract_inverted_index?: Record<string, number[]>;
  open_access?: { oa_url?: string };
  type?: string;
  cited_by_count?: number;
}

function invertAbstract(idx?: Record<string, number[]>): string {
  if (!idx) return '';
  const words: string[] = [];
  for (const [w, positions] of Object.entries(idx)) for (const p of positions) words[p] = w;
  return words.filter(Boolean).join(' ');
}

function splitName(full: string): Author {
  const parts = full.trim().split(/\s+/);
  if (parts.length === 1) return { family: parts[0] };
  return { family: parts[parts.length - 1], given: parts.slice(0, -1).join(' ') };
}

export async function openAlexSearch(query: string, perPage: number, cfg: LookupConfig) {
  const params = new URLSearchParams({ search: query, 'per-page': String(perPage) });
  if (cfg.openAlexKey) params.set('api_key', cfg.openAlexKey);
  if (cfg.contactEmail) params.set('mailto', cfg.contactEmail);
  const res = await fetch(`https://api.openalex.org/works?${params}`, { headers: { 'User-Agent': ua(cfg) }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`OpenAlex error ${res.status}`);
  const data = (await res.json()) as { results: OpenAlexWork[] };
  return data.results.map((w) => {
    const b = w.biblio ?? {};
    const meta: CitationMeta = {
      title: w.title ?? w.display_name,
      authors: (w.authorships ?? []).map((a) => a.author?.display_name).filter((n): n is string => !!n).map(splitName),
      year: w.publication_year,
      venue: w.primary_location?.source?.display_name,
      volume: b.volume,
      issue: b.issue,
      pages: b.first_page ? (b.last_page && b.last_page !== b.first_page ? `${b.first_page}-${b.last_page}` : b.first_page) : undefined,
      doi: w.doi ? w.doi.replace(/^https?:\/\/doi\.org\//, '') : undefined,
      url: w.primary_location?.landing_page_url ?? w.doi,
      type: w.type === 'book' ? 'book' : w.type === 'book-chapter' ? 'chapter' : 'article',
      verifiedBy: 'openalex',
    };
    return { meta, abstract: invertAbstract(w.abstract_inverted_index), oaUrl: w.open_access?.oa_url, citedBy: w.cited_by_count ?? 0 };
  });
}

/* --------------------------------------------- reference-list checking */

function titleSimilarity(reference: string, title: string): number {
  const t = tokenize(title);
  if (t.length === 0) return 0;
  const r = new Set(tokenize(reference));
  return t.filter((x) => r.has(x)).length / t.length;
}

export interface ReferenceCheck {
  reference: string;
  status: 'verified' | 'possible' | 'not_found';
  score: number;
  match?: CitationMeta;
  note: string;
}

/** Check a pasted reference list: does each entry correspond to a real indexed work? */
export async function checkReferences(text: string, cfg: LookupConfig): Promise<ReferenceCheck[]> {
  const refs = text
    .split(/\n\s*\n|\n(?=\s*(?:\[\d+\]|\d+\.\s|[A-Z][\p{L}'-]+,\s))/u)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length > 20)
    .slice(0, 60);
  const out: ReferenceCheck[] = [];
  for (const reference of refs) {
    try {
      const doi = normalizeDoi(reference);
      if (doi) {
        const hit = await crossrefByDoi(doi, cfg);
        if (hit) {
          const score = hit.meta.title ? titleSimilarity(reference, hit.meta.title) : 0;
          out.push({
            reference,
            status: score >= 0.7 ? 'verified' : 'possible',
            score,
            match: hit.meta,
            note: score >= 0.7 ? 'DOI resolves and title matches.' : 'DOI resolves, but to a work with a different title — check it.',
          });
          continue;
        }
        out.push({ reference, status: 'not_found', score: 0, note: `DOI ${doi} does not resolve in Crossref.` });
        continue;
      }
      const hits = await crossrefSearch(reference, 3, cfg);
      let best: { meta: CitationMeta; score: number } | null = null;
      for (const h of hits) {
        if (!h.meta.title) continue;
        let score = titleSimilarity(reference, h.meta.title);
        if (h.meta.year && !reference.includes(String(h.meta.year))) score -= 0.15;
        const fam = h.meta.authors[0]?.family;
        if (fam && !reference.toLowerCase().includes(fam.toLowerCase())) score -= 0.15;
        if (!best || score > best.score) best = { meta: h.meta, score };
      }
      if (best && best.score >= 0.85) out.push({ reference, status: 'verified', score: best.score, match: best.meta, note: 'Matches an indexed work (title, author and year).' });
      else if (best && best.score >= 0.55) out.push({ reference, status: 'possible', score: best.score, match: best.meta, note: 'Similar indexed work found — details differ. Check carefully.' });
      else out.push({ reference, status: 'not_found', score: best?.score ?? 0, note: 'No matching work found in Crossref. It may be fabricated, or not indexed (e.g. some books, theses, web pages).' });
    } catch (e) {
      out.push({ reference, status: 'not_found', score: 0, note: `Lookup failed: ${(e as Error).message}` });
    }
    await new Promise((r) => setTimeout(r, 120)); // be polite to Crossref
  }
  return out;
}

import type { CitationMeta, CitationStyle, Fact } from '../../shared/types.js';
import { formatInText, formatReference, sortKey } from '../citations/format.js';
import { MARKER_CLUSTER_RE, stripMarkers } from '../text/markers.js';

export interface RenderSource {
  id: string;
  name: string;
  citation?: CitationMeta;
}

/**
 * Turn an annotated draft into the final clean document. With a citation style,
 * fact markers become in-text citations of the facts' sources, and the reference
 * list is built only from sources that were actually cited.
 */
export function renderOutput(
  annotated: string,
  facts: Fact[],
  sources: RenderSource[],
  style: CitationStyle,
): { clean: string; bibliography: string[] } {
  if (style === 'none') return { clean: stripMarkers(annotated), bibliography: [] };
  const factSource = new Map(facts.map((f) => [f.id, f.sourceId]));
  const srcMap = new Map(sources.filter((s) => s.citation).map((s) => [s.id, s]));
  const order: string[] = [];

  const replaced = annotated.replace(MARKER_CLUSTER_RE, (cluster) => {
    const ids = [...cluster.matchAll(/F\d+/g)].map((m) => m[0]);
    const srcIds: string[] = [];
    for (const id of ids) {
      const sid = factSource.get(id);
      if (sid && srcMap.has(sid) && !srcIds.includes(sid)) srcIds.push(sid);
    }
    if (srcIds.length === 0) return '';
    for (const sid of srcIds) if (!order.includes(sid)) order.push(sid);
    const metas = srcIds.map((sid) => srcMap.get(sid)!.citation!);
    const numbers = srcIds.map((sid) => order.indexOf(sid) + 1);
    return ' ' + formatInText(metas, style, numbers);
  });

  const clean = stripMarkers(replaced);
  let entries = order.map((sid, i) => ({ meta: srcMap.get(sid)!.citation!, n: i + 1 }));
  if (style !== 'ieee') entries = entries.sort((a, b) => sortKey(a.meta).localeCompare(sortKey(b.meta)));
  return { clean, bibliography: entries.map((e) => formatReference(e.meta, style, e.n)) };
}

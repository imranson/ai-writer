/**
 * Inline annotation markers used in drafts:
 *   [F12] or [F3, F7]   – supporting fact ids
 *   [GK]                – general knowledge (assisted mode only)
 *   [[MISSING: ...]]    – information the writer needed but was not provided
 */

export const FACT_GROUP_RE = /\[(F\d+(?:\s*[,;]\s*F\d+)*)\]/g;
export const MARKER_CLUSTER_RE = /(?:[ \t]*\[(?:F\d+(?:\s*[,;]\s*F\d+)*|GK)\])+/g;
export const MISSING_RE = /\[\[\s*MISSING\s*:\s*([^\]]*?)\s*\]\]/gi;

export function parseMarkers(s: string): { factIds: string[]; gk: boolean; missing: string[] } {
  const factIds: string[] = [];
  for (const m of s.matchAll(FACT_GROUP_RE)) {
    for (const id of m[1].split(/\s*[,;]\s*/)) if (!factIds.includes(id)) factIds.push(id);
  }
  const missing = [...s.matchAll(MISSING_RE)].map((m) => m[1]);
  return { factIds, gk: /\[GK\]/.test(s), missing };
}

function tidy(s: string): string {
  return s
    .replace(/[ \t]+([.,;:!?)])/g, '$1')
    .replace(/\( +/g, '(')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+$/gm, '');
}

/** Remove fact/GK markers; render MISSING placeholders as visible "[MISSING: ...]". */
export function stripMarkers(s: string, opts: { keepMissing?: boolean } = {}): string {
  const keep = opts.keepMissing ?? true;
  const out = s
    .replace(MARKER_CLUSTER_RE, '')
    .replace(MISSING_RE, (_m, what: string) => (keep ? `[MISSING: ${what}]` : ''));
  return tidy(out);
}

/** Remove markers that reference fact ids not in `valid`. */
export function dropInvalidMarkers(s: string, valid: Set<string>): string {
  return s.replace(FACT_GROUP_RE, (_m, ids: string) => {
    const keep = ids.split(/\s*[,;]\s*/).filter((id) => valid.has(id));
    return keep.length ? `[${keep.join(', ')}]` : '';
  });
}

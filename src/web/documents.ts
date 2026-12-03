import { formats, tones, lengths, type WritingBrief } from '../shared/writing.ts';
export interface DocumentRecord extends WritingBrief {
  id: string;
  draft: string;
  updated: number;
}
const prefix = 'folio:doc:v1:';
export function newDocument(): DocumentRecord {
  return { id: crypto.randomUUID(), updated: Date.now(), format: 'general', tone: 'Professional', length: 'Medium', brief: '', notes: '', draft: '' };
}
export function listDocuments(): DocumentRecord[] {
  const docs: DocumentRecord[] = [];
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(prefix)) continue;
    try {
      const doc = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (doc && prefix + doc.id === key && ['draft','brief','notes'].every(field => typeof doc[field] === 'string') &&
        Number.isFinite(doc.updated) && formats.some(f => f.id === doc.format) && tones.includes(doc.tone) && lengths.includes(doc.length)) docs.push(doc);
    } catch { /* Skip unreadable records so other documents remain accessible. */ }
  }
  return docs.sort((a, b) => b.updated - a.updated);
}
export function saveDocument(doc: DocumentRecord) { localStorage.setItem(prefix + doc.id, JSON.stringify(doc)); }
export function titleOf(doc: DocumentRecord) {
  const heading = doc.draft.trim().split('\n')[0]?.replace(/^#+\s*/, '').trim();
  return (heading || doc.brief.trim() || 'Untitled document').slice(0, 90);
}

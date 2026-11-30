import { createStore, del, entries, set } from 'idb-keyval';
import { FORMATS, getFormat } from '../../shared/formats';
import type { Brief, ThinkMode } from '../../shared/types';

export interface Version {
  id: string;
  at: number;
  label: string;
  content: string;
}

export interface Doc {
  id: string;
  title: string;
  /** True once the user renames the document; until then the title follows the first heading. */
  titleEdited: boolean;
  createdAt: number;
  updatedAt: number;
  brief: Brief;
  useOutline: boolean;
  outline: string;
  content: string;
  versions: Version[];
}

// Own database name: an older 'ai-writer' database (from v1) may exist without this store.
const store = createStore('ai-writer-v2', 'docs');
const MAX_VERSIONS = 30;

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export async function loadDocs(): Promise<Doc[]> {
  const all = await entries<string, Doc>(store);
  return all.map(([, d]) => d).sort((a, b) => b.updatedAt - a.updatedAt);
}

export const saveDoc = (doc: Doc) => set(doc.id, doc, store);
export const removeDoc = (id: string) => del(id, store);

export function newDoc(formatId: string, language: string): Doc {
  const format = getFormat(formatId);
  const fields: Record<string, string> = {};
  for (const f of format.fields) if (f.kind === 'select' && f.options) fields[f.id] = f.options[0];
  const now = Date.now();
  return {
    id: uid(),
    title: `Untitled ${format.name}`,
    titleEdited: false,
    createdAt: now,
    updatedAt: now,
    brief: { formatId, fields, tone: format.defaultTone, length: { preset: 'medium' }, audience: '', language, instructions: '', references: [] },
    useOutline: Boolean(format.outlineFirst),
    outline: '',
    content: '',
    versions: [],
  };
}

export function withVersion(doc: Doc, label: string): Doc {
  if (!doc.content.trim()) return doc;
  if (doc.versions[0]?.content === doc.content) return doc;
  const v: Version = { id: uid(), at: Date.now(), label, content: doc.content };
  return { ...doc, versions: [v, ...doc.versions].slice(0, MAX_VERSIONS) };
}

export function titleFrom(content: string): string | null {
  const m = /^#\s+(.+?)\s*#*\s*$/m.exec(content) ?? /^\*\*Subject:\*\*\s*(.+)$/m.exec(content);
  return m ? m[1].replace(/[*_`]/g, '').trim().slice(0, 120) : null;
}

/* ------------------------------------------------------------- settings */

export interface Settings {
  model: string;
  think: ThinkMode;
  temperature: number | null;
  language: string;
}

const SETTINGS_KEY = 'ai-writer.settings';

export function loadSettings(): Settings {
  const defaults: Settings = { model: '', think: 'default', temperature: null, language: 'English (UK)' };
  try {
    return { ...defaults, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings>) };
  } catch {
    return defaults;
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

export { FORMATS };

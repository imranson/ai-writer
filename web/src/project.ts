import { createStore, del, get, keys, set } from 'idb-keyval';
import {
  type Analysis,
  assembleFacts,
  type Brief,
  type Fact,
  type ModelSettings,
  type Requirement,
  type Source,
  type Version,
} from '../../shared/types';

export interface Project {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  brief: Brief;
  jobDescription: string;
  sources: Source[];
  nextSourceNum: number;
  analysis?: Analysis;
  analysisKey?: string;
  requirements: Requirement[];
  answers: Record<string, string>;
  versions: Version[];
  activeVersionId?: string;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function newProject(name = 'Untitled document'): Project {
  const now = new Date().toISOString();
  return {
    id: uid(),
    name,
    createdAt: now,
    updatedAt: now,
    brief: { docType: 'general', instructions: '', strictness: 'strict', citationStyle: 'none' },
    jobDescription: '',
    sources: [],
    nextSourceNum: 1,
    requirements: [],
    answers: {},
    versions: [],
  };
}

/* ------------------------------------------------------------ storage */

const store = createStore('ai-writer', 'projects');

export async function loadProjects(): Promise<Project[]> {
  const ks = await keys(store);
  const ps = (await Promise.all(ks.map((k) => get<Project>(k, store)))).filter((p): p is Project => !!p);
  return ps.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
export const saveProject = (p: Project) => set(p.id, p, store);
export const removeProject = (id: string) => del(id, store);

const SETTINGS_KEY = 'ai-writer:settings';
export function loadSettings(defaults: { writer: string; verifier: string; analyzer: string }): ModelSettings {
  const base: ModelSettings = { ...defaults, maxIterations: 3, guard: 'remove_unsupported_and_partial', writerTemperature: 0.4 };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') };
  } catch {
    return base;
  }
}
export const saveSettings = (s: ModelSettings) => localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));

/* ------------------------------------------------------------ helpers */

/** Key that changes whenever inputs that affect requirement extraction change. */
export function analysisKey(p: Project): string {
  return JSON.stringify([p.brief.docType, p.brief.instructions, p.jobDescription, p.sources.filter((s) => s.role === 'guidelines').map((s) => s.content)]);
}

export function currentFacts(p: Project): Fact[] {
  return assembleFacts(
    p.analysis?.instructionFacts ?? [],
    p.sources.filter((s) => s.role === 'evidence').map((s) => ({ id: s.id, name: s.name, facts: s.facts ?? [] })),
  );
}

/**
 * Facts for refining an existing version: keep the version's fact ids stable (its
 * markers refer to them) and append any new facts with fresh ids. Facts whose source
 * was removed disappear, so their markers become invalid and get re-verified.
 */
export function factsForVersion(version: Version, current: Fact[]): Fact[] {
  const key = (f: Fact) => `${f.sourceId}|${f.statement}`;
  const currentKeys = new Set(current.map(key));
  const kept = version.facts.filter((f) => currentKeys.has(key(f)));
  const keptKeys = new Set(kept.map(key));
  let max = version.facts.reduce((m, f) => Math.max(m, Number(f.id.slice(1)) || 0), 0);
  const added = current.filter((f) => !keptKeys.has(key(f))).map((f) => ({ ...f, id: `F${++max}` }));
  return [...kept, ...added];
}

export function activeVersion(p: Project): Version | undefined {
  return p.versions.find((v) => v.id === p.activeVersionId) ?? p.versions[p.versions.length - 1];
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function slug(s: string) {
  return s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'document';
}

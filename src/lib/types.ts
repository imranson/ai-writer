export type WritingMode = 'create' | 'refine';
export type EditorView = 'write' | 'html' | 'css';

export interface StylePreset {
  id: string;
  name: string;
  description: string;
  prompt: string;
  swatch: string;
}

export interface FormatDefinition {
  id: string;
  name: string;
  shortName: string;
  description: string;
  guidance: string;
}

export interface WriterDocument {
  id: string;
  title: string;
  html: string;
  css: string;
  format: string;
  style: string;
  brief: string;
  mode?: WritingMode;
  sourceDraft?: string;
  customStyle?: string;
  pageLimit: number;
  updatedAt: string;
  createdAt: string;
}

export interface GenerateRequest {
  prompt: string;
  mode: WritingMode;
  sourceDraft?: string;
  currentDocument?: Pick<WriterDocument, 'title' | 'html' | 'css'>;
  format: string;
  style: string;
  customStyle?: string;
  pageLimit: number;
  model?: string;
}

export interface GenerateResponse {
  title: string;
  html: string;
  css: string;
  summary: string;
}

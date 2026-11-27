import type { PipelineEvent } from '../../shared/types.js';
import type { LLM } from '../llm/ollama.js';

export interface PipelineDeps {
  llm: LLM;
  concurrency: number;
  signal?: AbortSignal;
  emit: (e: PipelineEvent) => void;
}

export function stage(deps: PipelineDeps, stage: string, message: string, iteration?: number) {
  deps.emit({ type: 'stage', stage, message, iteration });
}

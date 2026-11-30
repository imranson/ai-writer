import { z } from 'zod';

import { LIMITS } from './limits.js';

export { LIMITS };

export const ReferenceSchema = z.object({
  name: z.string().trim().min(1).max(200),
  text: z.string().max(LIMITS.referenceChars),
});
export type Reference = z.infer<typeof ReferenceSchema>;

export const BriefSchema = z.object({
  formatId: z.string().max(64),
  fields: z.record(z.string().max(64), z.string().max(LIMITS.fieldChars)).default({}),
  tone: z.string().max(80).default(''),
  length: z
    .object({
      preset: z.enum(['short', 'medium', 'long', 'custom']).default('medium'),
      words: z.number().int().min(10).max(30_000).optional(),
    })
    .default({ preset: 'medium' }),
  audience: z.string().max(500).default(''),
  language: z.string().max(80).default('English (UK)'),
  instructions: z.string().max(LIMITS.fieldChars).default(''),
  references: z
    .array(ReferenceSchema)
    .max(LIMITS.references)
    .default([])
    .refine((r) => r.reduce((n, x) => n + x.text.length, 0) <= LIMITS.totalReferenceChars, {
      message: `Reference material is limited to ${LIMITS.totalReferenceChars.toLocaleString()} characters in total`,
    }),
});
export type Brief = z.infer<typeof BriefSchema>;

/** default = model's own setting; low = light reasoning (accepted by most cloud models). */
export const ThinkSchema = z.enum(['default', 'on', 'low', 'off']);
export type ThinkMode = z.infer<typeof ThinkSchema>;

const common = {
  model: z
    .string()
    .max(120)
    .regex(/^[\w.:\-/]+$/, 'Invalid model name')
    .optional(),
  think: ThinkSchema.default('default'),
  temperature: z.number().min(0).max(2).optional(),
};

const doc = z.string().max(LIMITS.documentChars);

export const WriteRequestSchema = z.discriminatedUnion('task', [
  z.object({ task: z.literal('draft'), brief: BriefSchema, outline: z.string().max(60_000).optional(), ...common }),
  z.object({ task: z.literal('outline'), brief: BriefSchema, ...common }),
  z.object({
    task: z.literal('section'),
    brief: BriefSchema,
    outline: z.string().min(1).max(60_000),
    sectionIndex: z.number().int().min(0).max(200),
    soFar: doc.default(''),
    ...common,
  }),
  z.object({
    task: z.literal('revise'),
    brief: BriefSchema.optional(),
    document: doc.min(1),
    instruction: z.string().trim().min(1).max(LIMITS.instructionChars),
    selection: z.object({ start: z.number().int().min(0), end: z.number().int().min(0) }).optional(),
    ...common,
  }),
  z.object({ task: z.literal('continue'), brief: BriefSchema.optional(), document: doc.min(1), ...common }),
]);
export type WriteRequest = z.infer<typeof WriteRequestSchema>;
export type WriteTask = WriteRequest['task'];

/** Newline-delimited JSON events streamed by POST /api/write. */
export type StreamEvent =
  | { t: 'start'; model: string }
  | { t: 'thinking'; text: string }
  | { t: 'delta'; text: string }
  | { t: 'done'; promptTokens?: number; outputTokens?: number; seconds?: number; truncated?: boolean }
  | { t: 'error'; message: string }
  | { t: 'ping' };

export interface ModelInfo {
  name: string;
  capabilities: string[];
}

export interface AppInfo {
  authRequired: boolean;
  authenticated: boolean;
  hasApiKey: boolean;
  defaultModel: string;
}

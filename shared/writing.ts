export const defaultModels = ['gpt-oss:120b', 'gpt-oss:20b']
export const formats = [
  'General writing',
  'Personal essay',
  'Article',
  'CV / résumé',
  'Research paper',
  'Cover letter',
  'Report',
  'Email',
  'Custom',
]
export const tones = [
  'Natural',
  'Professional',
  'Academic',
  'Conversational',
  'Persuasive',
  'Creative',
]
export interface WritingRequest {
  mode: 'compose' | 'refine'
  prompt: string
  format: string
  tone: string
  audience: string
  model: string
  draft: string
}

export function validRequest(
  value: unknown,
  models: string[],
): value is WritingRequest {
  if (!value || typeof value !== 'object') return false
  const r = value as Record<string, unknown>
  const limits = {
    prompt: 12000,
    format: 100,
    tone: 100,
    audience: 300,
    draft: 160000,
    model: 160,
  }
  for (const [name, limit] of Object.entries(limits)) {
    const field = r[name]
    if (typeof field !== 'string' || field.length > limit) return false
  }
  return (
    (r.mode === 'compose' || r.mode === 'refine') &&
    !!(r.prompt as string).trim() &&
    !!(r.format as string).trim() &&
    models.includes(r.model as string) &&
    (r.mode !== 'refine' || !!(r.draft as string).trim())
  )
}

export function writingMessages(request: WritingRequest) {
  const { mode, prompt, format, tone, audience, draft } = request
  return [
    {
      role: 'system',
      content:
        'You are a writing editor. Return a complete, polished Markdown document beginning with one H1 title. Follow the requested genre, audience and tone. Use only supplied facts for personal details, citations and research findings. Mark missing factual details with clear placeholders. Do not wrap the document in a code fence. When revising, preserve supplied facts, intent and sources unless the writer requests changes.',
    },
    {
      role: 'user',
      content: JSON.stringify({
        task:
          mode === 'compose'
            ? 'Write a new document'
            : 'Revise the supplied document',
        format,
        tone,
        audience,
        instructions: prompt,
        ...(mode === 'refine' ? { sourceDocument: draft } : {}),
      }),
    },
  ]
}

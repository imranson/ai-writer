import { writingMessages, type WritingRequest } from '../shared/writing.ts'

export class GenerationError extends Error {
  status: number
  constructor(message: string, status = 502) {
    super(message)
    this.status = status
  }
}

const upstreamErrors: Record<number, string> = {
  401: 'Ollama rejected the API key. Check your connection settings.',
  403: 'This key cannot access the selected model.',
  404: 'This model is unavailable. Select another model.',
  429: 'Ollama reached its usage limit. Try again later.',
}

export async function generateMarkdown(
  request: WritingRequest,
  key: string,
  signal: AbortSignal,
) {
  const response = await fetch('https://ollama.com/api/chat', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + key,
    },
    body: JSON.stringify({
      model: request.model,
      messages: writingMessages(request),
      stream: false,
    }),
  })
  if (!response.ok) {
    throw new GenerationError(
      upstreamErrors[response.status] ||
        'Ollama could not complete the request. Please try again.',
      response.status === 429 ? 429 : 502,
    )
  }
  const data = await response.json()
  const markdown = data.message?.content
  if (
    typeof markdown !== 'string' ||
    !markdown.trim() ||
    data.error ||
    data.done !== true ||
    data.done_reason === 'length'
  ) {
    throw new GenerationError(
      'No complete draft came back from Ollama. Try a shorter brief.',
    )
  }
  return markdown as string
}

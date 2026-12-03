import { formats, type WritingBrief } from '../shared/writing.ts';

export interface Message { role: 'system' | 'user'; content: string }
export interface WritingProvider {
  generate(model: string, messages: Message[], signal: AbortSignal): Promise<string>;
}

export function buildMessages(input: WritingBrief): Message[] {
  const format = formats.find(item => item.id === input.format);
  if (!format) throw new Error('Unknown writing format');
  const words = { Short: '150–300', Medium: '400–700', Long: '900–1500' };
  return [
    { role: 'system', content: [
      'You are a writing editor. Return only the finished draft in Markdown, in the language requested by the writer.',
      'Use the reference notes as source material. For factual work, never fabricate facts, credentials, quotations or citations. Mark information the writer needs to supply in square brackets.',
      'Write a ' + format.label + ' document. ' + format.guidance,
      'Use a ' + input.tone + ' tone. Aim for ' + words[input.length] + ' words unless the brief specifies a length.'
    ].join('\n') },
    { role: 'user', content: JSON.stringify({ writingBrief: input.brief, referenceNotes: input.notes }) }
  ];
}

export class GenerationError extends Error {
  readonly status: 502 | 503 | 504 | 429;
  constructor(message: string, status: 502 | 503 | 504 | 429 = 502) {
    super(message);
    this.status = status;
  }
}

export function ollamaCloud(apiKey: string): WritingProvider {
  return {
    async generate(model, messages, signal) {
      if (!apiKey) throw new GenerationError('Set OLLAMA_API_KEY on the server to generate a draft.', 503);
      const response = await fetch('https://ollama.com/api/chat', {
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
        body: JSON.stringify({ model, messages, stream: false })
      });
      if (!response.ok) {
        if (response.status === 429) throw new GenerationError('Ollama Cloud has reached its usage limit. Try again later.', 429);
        if ([401, 403].includes(response.status)) throw new GenerationError('Ollama Cloud rejected the server credentials. Check the API key and model access.');
        if (response.status === 404) throw new GenerationError('This model is unavailable on Ollama Cloud. Choose another model.');
        throw new GenerationError('Ollama Cloud could not complete this draft. Please try again.');
      }
      const result = await response.json();
      const draft = result.message?.content;
      if (!result.done || typeof draft !== 'string' || !draft.trim()) throw new GenerationError('The model returned an incomplete response. Please try again.');
      if (result.done_reason === 'length') throw new GenerationError('The model reached its output limit. Try a shorter brief or another model.');
      return draft.trim();
    }
  };
}

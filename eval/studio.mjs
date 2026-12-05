import {chatPayload} from '../src/server.ts'
import {edit} from '../src/core.ts'

// Headless document tools. All cases start with a private in-memory document.
export async function runCase({model, prompt, doc}, request = fetch) {
  const messages = [{role: 'user', content: prompt}]
  const trace = []
  if (!process.env.OLLAMA_API_KEY && request === fetch) throw Error('Set OLLAMA_API_KEY to run the Studio adapter.')
  for (let turn = 0; turn < 14; turn++) {
    const payload = chatPayload(messages, doc, new Date('2026-01-01T00:00:00Z'))
    const response = await request('https://ollama.com/api/chat', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OLLAMA_API_KEY},
      body: JSON.stringify({...payload, model, stream: false}),
      signal: AbortSignal.timeout(90000)
    })
    if (!response.ok) throw Error('Ollama HTTP ' + response.status)
    const {message, error} = await response.json()
    if (error || message?.role !== 'assistant') throw Error(error || 'Missing assistant message')
    messages.push(message)
    if (!message.tool_calls?.length) return {doc, reply: message.content, trace}
    for (const {function: call} of message.tool_calls) {
      let result
      try {
        if (call.name === 'read_document') result = JSON.stringify(doc)
        else if (call.name === 'edit_document') {
          doc = edit(doc, doc, call.arguments)
          result = 'Edit applied'
        } else throw Error('Tool unavailable for offline document tasks')
      } catch (err) { result = String(err) }
      trace.push({name: call.name, arguments: call.arguments, result})
      messages.push({role: 'tool', tool_name: call.name, content: result})
    }
  }
  throw Error('14-turn limit reached')
}

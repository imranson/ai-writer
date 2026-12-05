import {modelPayload,lookupModelWindow} from '../src/server.ts'
import {maxModelRounds,contextView,DocumentReader,readHistory,workingNote} from '../src/context.ts'
import {edit} from '../src/core.ts'

// Headless document tools. All cases start with a private in-memory document.
export async function runCase({model, prompt, doc, history = []}, request = fetch) {
  let note = ''
  const messages = [...history, {role: 'user', content: prompt}]
  const trace = []
  const reader = new DocumentReader()
  if (!process.env.OLLAMA_API_KEY && request === fetch) throw Error('Set OLLAMA_API_KEY to run the Studio adapter.')
  const capacity=request===fetch ? await lookupModelWindow(model) : undefined
  for (let turn = 0; turn < maxModelRounds; turn++) {
    const archiveCount = messages.length
    const view = contextView(messages, doc, note, capacity)
    view.readProgress = reader.progress(doc)
    const payload = modelPayload(view, new Date('2026-01-01T00:00:00Z'))
    const response = await request('https://ollama.com/api/chat', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OLLAMA_API_KEY},
      body: JSON.stringify({...payload, model, stream: false}),
      signal: AbortSignal.timeout(90000)
    })
    if (!response.ok) throw Error('Ollama HTTP ' + response.status)
    const {message, error, done_reason} = await response.json()
    if (error || message?.role !== 'assistant') throw Error(error || 'Missing assistant message')
    if (done_reason === 'length') throw Error('Model reached the output limit')
    messages.push(message)
    if (!message.tool_calls?.length) return {doc, reply: message.content, trace}
    for (const {function: call} of message.tool_calls) {
      let result
      try {
        if (!payload.tools.some(tool => tool.function.name === call.name)) throw Error('Tool unavailable this round. Continue with the available tools.')
        if (call.name === 'read_document') result = reader.read(doc, call.arguments)
        else if (call.name === 'save_note') {note = workingNote(call.arguments); result = 'Note saved'}
        else if (call.name === 'read_history') result = readHistory(messages, call.arguments, archiveCount)
        else if (call.name === 'edit_document') {
          doc = edit(doc, doc, call.arguments)
          result = 'Edit applied'
        } else throw Error('Tool unavailable for offline document tasks')
      } catch (err) { result = String(err) }
      trace.push({name: call.name, arguments: call.arguments, result})
      messages.push({role: 'tool', tool_name: call.name, content: result})
    }
    reader.progress(doc)
    reader.checkProgress()
  }
  throw Error(maxModelRounds+'-round limit reached')
}

import {parseArgs} from 'node:util'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cases} from './cases.mjs'

const {values} = parseArgs({options: {
  model: {type: 'string'}, harness: {type: 'string'}, list: {type: 'boolean'}
}})
if (values.list) {
  for (const {id, prompt} of cases) console.log(id, prompt)
} else {
  const adapter = values.harness ? pathToFileURL(resolve(values.harness)) : new URL('./studio.mjs', import.meta.url)
  const {runCase} = await import(adapter)
  if (typeof runCase !== 'function') throw Error('Harness must export runCase')
  const model = values.model || process.env.OLLAMA_MODEL || (await import('../src/server.ts')).model
  const results = []
  for (const task of cases) {
    const start = performance.now()
    let result
    try {
      const actual = await runCase({model, prompt: task.prompt, doc: {...task.doc}, history: structuredClone(task.history || [])})
      if (typeof actual?.reply !== 'string' || typeof actual.doc?.html !== 'string' || typeof actual.doc?.css !== 'string') {
        throw Error('Harness must return a reply string and document HTML and CSS strings')
      }
      const checks = {html: actual.doc.html === task.expected.html, css: actual.doc.css === task.expected.css}
      if (task.reply) checks.reply = actual.reply.trim() === task.reply
      result = {status: Object.values(checks).every(Boolean) ? 'pass' : 'fail', checks, actual}
    } catch (error) {
      result = {status: 'error', error: String(error)}
    }
    results.push({id: task.id, ...result, elapsedMs: Math.round(performance.now() - start)})
  }
  const passed = results.filter(r => r.status === 'pass').length
  console.log(JSON.stringify({suiteVersion: 3, model, harness: values.harness || 'studio', passed, total: cases.length, results}, null, 2))
  if (passed !== cases.length) process.exitCode = 1
}

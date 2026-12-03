import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  validRequest,
  writingMessages,
  type WritingRequest,
} from '../shared/writing.ts'
import { generateMarkdown } from '../server/ollama.ts'

const brief: WritingRequest = {
  mode: 'compose',
  prompt: 'Draft a submission from the supplied notes.',
  format: 'Grant proposal',
  tone: 'Academic',
  audience: 'Review committee',
  model: 'model-a',
  draft: 'An unrelated open document',
}

test('custom formats use the shared generator without sending the open document when composing', async (t) => {
  assert.ok(validRequest(brief, ['model-a']))
  const upstream = t.mock.method(
    globalThis,
    'fetch',
    async (url: string, init: RequestInit) => {
      assert.equal(url, 'https://ollama.com/api/chat')
      assert.equal(
        new Headers(init.headers).get('authorization'),
        'Bearer test-key',
      )
      const body = JSON.parse(String(init.body))
      assert.equal(body.model, brief.model)
      assert.equal(body.stream, false)
      const details = JSON.parse(body.messages[1].content)
      assert.equal(details.format, 'Grant proposal')
      assert.equal(details.audience, 'Review committee')
      assert.equal(details.sourceDocument, undefined)
      return Response.json({
        done: true,
        done_reason: 'stop',
        message: { content: '# Submission' },
      })
    },
  )
  assert.equal(
    await generateMarkdown(brief, 'test-key', new AbortController().signal),
    '# Submission',
  )
  assert.equal(upstream.mock.callCount(), 1)
})

test('revision requires and forwards the complete source draft', () => {
  const revision = { ...brief, mode: 'refine' as const }
  assert.equal(validRequest({ ...revision, draft: ' ' }, ['model-a']), false)
  assert.equal(validRequest(revision, ['another-model']), false)
  assert.ok(validRequest(revision, ['model-a']))
  assert.equal(
    JSON.parse(writingMessages(revision)[1].content).sourceDocument,
    revision.draft,
  )
})

test('truncated and empty provider responses never become finished documents', async (t) => {
  for (const data of [
    {
      done: true,
      done_reason: 'length',
      message: { content: 'Partial reply' },
    },
    { done: false, message: { content: 'Incomplete' } },
    { done: true, message: { content: '   ' } },
  ]) {
    const mock = t.mock.method(globalThis, 'fetch', async () =>
      Response.json(data),
    )
    await assert.rejects(
      generateMarkdown(brief, 'test-key', new AbortController().signal),
      /No complete draft/,
    )
    mock.mock.restore()
  }
})

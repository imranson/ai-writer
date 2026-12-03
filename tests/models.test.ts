import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createModelCatalog } from '../server/models.ts'

test('lists every discovered model with exact tags, even with the older two-model configuration', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, 'https://ollama.com/api/tags')
    return Response.json({
      models: [
        { model: 'new-writer:latest', capabilities: ['completion'] },
        { name: 'gpt-oss:20b' },
        { name: 'gpt-oss:120b' },
        { model: 'classifier', capabilities: ['decision'] },
        { name: 'new-writer:latest' },
      ],
    })
  })
  const catalog = createModelCatalog(['gpt-oss:20b', 'gpt-oss:120b'])
  const [a, b] = await Promise.all([catalog(), catalog()])
  assert.deepEqual(a.models, [
    'gpt-oss:20b',
    'gpt-oss:120b',
    'classifier',
    'new-writer:latest',
  ])
  assert.deepEqual(a.nonWritingModels, ['classifier'])
  assert.equal(b, a)
  assert.equal(await catalog(), a)
  assert.equal(request.mock.callCount(), 1)
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 11 * 60_000)
  request.mock.mockImplementation(
    async () => new Response(null, { status: 503 }),
  )
  assert.deepEqual(await catalog(), { ...a, catalogUnavailable: true })
})

test('uses configured fallbacks for a cold start during a catalog outage', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [] }))
  const catalog = await createModelCatalog(['my-model'])()
  assert.deepEqual(catalog.models, ['my-model', 'gpt-oss:120b', 'gpt-oss:20b'])
  assert.equal(catalog.catalogUnavailable, true)
})

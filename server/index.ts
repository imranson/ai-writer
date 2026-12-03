import express from 'express'
import { timingSafeEqual, createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { validRequest } from '../shared/writing.ts'

import { createModelCatalog } from './models.ts'
import { generateMarkdown, GenerationError } from './ollama.ts'

const app = express()
const preferredModels =
  process.env.OLLAMA_MODELS?.split(',')
    .map((s) => s.trim())
    .filter(Boolean) || []
const getCatalog = createModelCatalog(preferredModels)
app.disable('x-powered-by')
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' })
})
const password = process.env.WORKSPACE_PASSWORD
if (password) {
  const digest = (s: string) => createHash('sha256').update(s).digest()
  const expected = digest(
    'Basic ' + Buffer.from('folio:' + password).toString('base64'),
  )
  app.use((req, res, next) => {
    if (timingSafeEqual(expected, digest(req.get('authorization') || '')))
      return next()
    res
      .set('WWW-Authenticate', 'Basic realm="Folio", charset="UTF-8"')
      .status(401)
      .send('Sign in to Folio.')
  })
}
app.use('/api', express.json({ limit: '1mb' }), (_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})
app.get('/api/config', async (_req, res) => {
  res.json({
    ...(await getCatalog()),
    configured: !!process.env.OLLAMA_API_KEY,
  })
})
app.post('/api/write', async (req, res) => {
  const { models, nonWritingModels } = await getCatalog()
  if (
    !validRequest(req.body, models) ||
    nonWritingModels.includes(req.body.model)
  ) {
    res
      .status(400)
      .json({ error: 'Check your brief, format, model and draft length.' })
    return
  }
  const key = req.get('x-ollama-key') || process.env.OLLAMA_API_KEY
  if (!key) {
    res
      .status(503)
      .json({ error: 'Connect an Ollama API key to generate a draft.' })
    return
  }
  const controller = new AbortController()
  res.on('close', () => controller.abort())
  const signal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(180000),
  ])
  try {
    const markdown = await generateMarkdown(req.body, key, signal)
    res.json({ markdown })
  } catch (error) {
    if (controller.signal.aborted) return
    if (error instanceof GenerationError) {
      res.status(error.status).json({ error: error.message })
      return
    }
    res.status(signal.aborted ? 504 : 502).json({
      error: signal.aborted
        ? 'Generation timed out. Try a shorter brief.'
        : 'Could not reach Ollama. Please try again.',
    })
  }
})
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Unknown API endpoint.' })
})
if (process.argv.includes('--dev')) {
  const { createServer } = await import('vite')
  const dev = await createServer({
    server: { middlewareMode: true },
    appType: 'spa',
  })
  app.use(dev.middlewares)
} else {
  app.use(express.static(resolve('dist')))
  app.get('/', (_req, res) => {
    res.sendFile(resolve('dist/index.html'))
  })
}
const port = Number(process.env.PORT || 3000)
const host = process.env.HOST || '0.0.0.0'
app.listen(port, host, (error?: Error) => {
  if (error) {
    console.error('Folio failed to start:', error.message)
    process.exitCode = 1
    return
  }
  console.log('Folio is ready on http://localhost:' + port)
})

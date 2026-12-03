import { defaultModels } from '../shared/writing.ts'

interface Catalog {
  models: string[]
  nonWritingModels: string[]
  catalogUnavailable: boolean
}

export function createModelCatalog(preferred: string[] = []) {
  const fallback = [...new Set([...preferred, ...defaultModels])]
  let catalog: Catalog = {
    models: fallback,
    nonWritingModels: [],
    catalogUnavailable: true,
  }
  let refreshAfter = 0
  let pending: Promise<Catalog> | undefined

  async function refresh(): Promise<Catalog> {
    try {
      const response = await fetch('https://ollama.com/api/tags', {
        signal: AbortSignal.timeout(5000),
      })
      if (!response.ok) throw new Error('Catalog unavailable')
      const data = await response.json()
      const ids = new Set<string>()
      const nonWritingModels = new Set<string>()
      for (const entry of data.models) {
        const id = entry?.model || entry?.name
        if (typeof id !== 'string' || !id.trim()) continue
        ids.add(id)
        if (
          Array.isArray(entry.capabilities) &&
          entry.capabilities.length &&
          !entry.capabilities.includes('completion')
        ) {
          nonWritingModels.add(id)
        }
      }
      if (!ids.size) throw new Error('Empty catalog')
      const models = [
        ...new Set([
          ...fallback.filter((id) => ids.has(id)),
          ...[...ids].sort(),
        ]),
      ]
      catalog = {
        models,
        nonWritingModels: [...nonWritingModels],
        catalogUnavailable: false,
      }
      refreshAfter = Date.now() + 10 * 60_000
    } catch {
      catalog = { ...catalog, catalogUnavailable: true }
      refreshAfter = Date.now() + 30_000
    }
    return catalog
  }

  return function getCatalog(): Promise<Catalog> {
    if (Date.now() < refreshAfter) return Promise.resolve(catalog)
    pending ??= refresh().finally(() => {
      pending = undefined
    })
    return pending
  }
}

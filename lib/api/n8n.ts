// n8n API adapter (handover §5). Each call is one n8n execution: keep calls few.
import { authEnabled, supabase } from '../supabase'
import { ApiError, type ImageApi, type ImageDetail, type ImageSummary, type Page, type Vocabulary } from './types'

const BASE = process.env.NEXT_PUBLIC_IMAGEPIPE_API ?? ''

async function token(): Promise<string | null> {
  if (!authEnabled) return null
  const { data } = await supabase().auth.getSession()
  return data.session?.access_token ?? null
}

/** GET with bearer token. On 401 refresh once and retry (06 §1). */
export async function apiGet<T>(path: string, params: Record<string, string | number | undefined>, signal?: AbortSignal): Promise<T> {
  if (!BASE) throw new ApiError(0, 'not_configured', 'NEXT_PUBLIC_IMAGEPIPE_API is not set')
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v))
  const url = `${BASE}${path}${qs.size ? `?${qs}` : ''}`
  const go = async () => {
    const t = await token()
    return fetch(url, { headers: t ? { Authorization: `Bearer ${t}` } : {}, signal })
  }
  let res = await go()
  if (res.status === 401 && authEnabled) {
    await supabase().auth.refreshSession()
    res = await go()
  }
  if (!res.ok) {
    let code = 'server_error'
    let message = res.statusText
    try {
      const body = await res.json()
      code = body?.error?.code ?? code
      message = body?.error?.message ?? message
    } catch {}
    throw new ApiError(res.status, code, message)
  }
  return res.json() as Promise<T>
}

const cache = new Map<string, Promise<unknown>>()
function once<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (!cache.has(key)) {
    const p = fn().catch((e) => (cache.delete(key), Promise.reject(e)))
    cache.set(key, p)
  }
  return cache.get(key) as Promise<T>
}

export const n8nApi: ImageApi = {
  source: 'api',
  listImages({ cursor, limit = 60, filters, signal }) {
    return apiGet<Page>('/images', { cursor: cursor ?? undefined, limit, device: filters?.device, kind: filters?.kind }, signal)
  },
  getImage(id, signal) {
    return apiGet<ImageDetail>(`/images/${encodeURIComponent(id)}`, {}, signal)
  },
  async related(image, opts) {
    // Needs n8n gap 3 (match-any tag filter). Until it exists this returns nothing useful.
    if (!image.tags.length) return []
    const r = await apiGet<Page>('/images', {
      tags_any: image.tags.join(','), exclude: image.id, order: 'overlap_desc', limit: opts?.limit ?? 60,
    }, opts?.signal)
    return r.results
  },
  async refresh(images) {
    // One call per image: costly in runs. Prefer the Supabase adapter's batch re-sign while it is available.
    return Promise.all(images.map((i) => n8nApi.getImage(i.id) as Promise<ImageSummary>))
  },
  search(q, opts) {
    const f = opts?.filters
    const key = JSON.stringify([q, f?.device, f?.kind])
    return once(key, () =>
      apiGet<{ results: ImageSummary[] }>('/search', { q, device: f?.device, kind: f?.kind, limit: opts?.limit ?? 100 }, opts?.signal)
        .then((r) => r.results),
    )
  },
  vocabulary(signal) {
    return once('vocabulary', () => apiGet<Vocabulary>('/vocabulary', {}, signal))
  },
}

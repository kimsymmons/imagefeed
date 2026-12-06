// Direct Supabase reads (handover §6). Read-only; works before the n8n API exists.
// RLS limits reads to the owner. Never select `embedding`.
import { supabase } from '../supabase'
import { n8nApi } from './n8n'
import { ApiError, rankRelated, type ImageApi, type ImageDetail, type ImageSummary } from './types'

const COLS = 'id,title,width,height,kind,device,captured_at,captured_tz,content_type,tags,free_tags,colours,path_thumb,bucket,created_at'
const DETAIL_COLS = `${COLS},path_original,description,ocr_text,source_app,status,prompt_version,classification`
const TTL = 3600

type Row = Omit<ImageSummary, 'thumb_url' | 'url_expires_at'> & {
  path_thumb: string
  bucket: string
  created_at: string
  path_original?: string
}

// Keep storage paths out of the UI types, keyed by id, for re-signing.
const paths = new Map<string, { bucket: string; thumb: string }>()

async function sign(rows: Row[]): Promise<ImageSummary[]> {
  if (!rows.length) return []
  const byBucket = new Map<string, Row[]>()
  for (const r of rows) {
    paths.set(r.id, { bucket: r.bucket, thumb: r.path_thumb })
    byBucket.set(r.bucket, [...(byBucket.get(r.bucket) ?? []), r])
  }
  const exp = new Date(Date.now() + TTL * 1000).toISOString()
  const urls = new Map<string, string>()
  for (const [bucket, list] of byBucket) {
    const { data, error } = await supabase().storage.from(bucket).createSignedUrls(list.map((r) => r.path_thumb), TTL)
    if (error) throw new ApiError(500, 'server_error', error.message)
    data.forEach((d, i) => d.signedUrl && urls.set(list[i].id, d.signedUrl))
  }
  return rows.map(({ path_thumb, bucket, path_original, ...r }) => ({
    ...r,
    tags: r.tags ?? [],
    free_tags: r.free_tags ?? [],
    colours: r.colours ?? [],
    thumb_url: urls.get(r.id) ?? '',
    url_expires_at: exp,
  }))
}

function fail(error: { message: string; code?: string } | null) {
  if (error) throw new ApiError(500, error.code ?? 'server_error', error.message)
}

export const supabaseApi: ImageApi = {
  source: 'supabase',
  async listImages({ cursor, limit = 60, filters, signal }) {
    const from = cursor ? Number(cursor) : 0
    let q = supabase().from('images').select(COLS).eq('status', 'kept')
    if (filters?.device) q = q.eq('device', filters.device)
    if (filters?.kind) q = q.eq('kind', filters.kind)
    // Null captured_at sorts by created_at (06 gap 4) only approximately here: nulls go last.
    q = q.order('captured_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false })
    const { data, error } = await q.range(from, from + limit - 1).abortSignal(signal ?? new AbortController().signal)
    fail(error)
    const rows = (data ?? []) as unknown as Row[]
    return { results: await sign(rows), next_cursor: rows.length === limit ? String(from + limit) : null }
  },
  async getImage(id, signal) {
    const { data, error } = await supabase().from('images').select(DETAIL_COLS).eq('id', id).eq('status', 'kept')
      .abortSignal(signal ?? new AbortController().signal).maybeSingle()
    fail(error)
    if (!data) throw new ApiError(404, 'not_found', 'Unknown image')
    const row = data as unknown as Row & ImageDetail & { path_original: string }
    const [summary] = await sign([row])
    const { data: o, error: e2 } = await supabase().storage.from(row.bucket).createSignedUrl(row.path_original, TTL)
    if (e2) throw new ApiError(500, 'server_error', e2.message)
    return {
      ...summary,
      description: row.description, ocr_text: row.ocr_text, source_app: row.source_app,
      original_url: o.signedUrl, status: row.status, prompt_version: row.prompt_version,
      classification: row.classification, created_at: row.created_at,
    }
  },
  async related(image, opts) {
    if (!image.tags.length) return []
    // Match any tag (array overlap), then rank by shared-tag count in the browser.
    const { data, error } = await supabase().from('images').select(COLS).eq('status', 'kept')
      .overlaps('tags', image.tags).neq('id', image.id)
      .order('captured_at', { ascending: false, nullsFirst: false }).limit(200)
      .abortSignal(opts?.signal ?? new AbortController().signal)
    fail(error)
    const ranked = rankRelated(image, (data ?? []) as unknown as ImageSummary[]).slice(0, opts?.limit ?? 60)
    return sign(ranked as unknown as Row[])
  },
  async refresh(images) {
    const rows = images
      .map((i) => ({ i, p: paths.get(i.id) }))
      .filter((x) => x.p)
      .map(({ i, p }) => ({ ...i, path_thumb: p!.thumb, bucket: p!.bucket }) as unknown as Row)
    const fresh = await sign(rows)
    const byId = new Map(fresh.map((f) => [f.id, f]))
    return images.map((i) => byId.get(i.id) ?? i)
  },
  // Search and vocabulary need the n8n API (handover §6).
  search: (q, opts) => n8nApi.search(q, opts),
  vocabulary: (signal) => n8nApi.vocabulary(signal),
}

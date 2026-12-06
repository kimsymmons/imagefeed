// Types from Kim's handover v0.1 §5.1.
export type Device = 'iphone' | 'ipad' | 'mac' | string
export type Kind = 'screenshot' | 'photo'
export type Colour = { hex: string; name: string | null; share: number | null }

export interface ImageSummary {
  id: string
  title: string | null
  thumb_url: string
  url_expires_at: string
  width: number | null
  height: number | null
  kind: Kind
  device: Device
  captured_at: string | null
  captured_tz: string | null
  content_type: string | null
  tags: string[]
  free_tags: string[]
  colours: Colour[]
  score?: number
}

export interface ImageDetail extends ImageSummary {
  description: string | null
  ocr_text: string | null
  source_app: string | null
  original_url: string
  status: 'kept' | 'review'
  prompt_version: number | null
  classification: { decision: 'keep' | 'reject' | 'unsure'; confidence: number; reason: string } | null
  created_at: string
}

export interface Filters {
  device?: string
  kind?: string
}

export interface Page {
  results: ImageSummary[]
  next_cursor: string | null
}

export interface Vocabulary {
  prompt_version: number | null
  tags: string[]
  content_types: string[]
  devices: string[]
  kinds: string[]
}

/** One interface, three back ends (01 §Slices). The UI only talks to this. */
export interface ImageApi {
  readonly source: 'mock' | 'supabase' | 'api'
  listImages(opts: { cursor?: string | null; limit?: number; filters?: Filters; signal?: AbortSignal }): Promise<Page>
  getImage(id: string, signal?: AbortSignal): Promise<ImageDetail>
  /** Images sharing any tag with `image`, most shared first, then newest (04 §7). */
  related(image: ImageSummary, opts?: { limit?: number; signal?: AbortSignal }): Promise<ImageSummary[]>
  /** Fresh signed URLs for these records (06 §4). Returns the records with new URLs. */
  refresh(images: ImageSummary[]): Promise<ImageSummary[]>
  search(q: string, opts?: { filters?: Filters; limit?: number; signal?: AbortSignal }): Promise<ImageSummary[]>
  vocabulary(signal?: AbortSignal): Promise<Vocabulary>
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message)
  }
}

/** Order related images: most shared tags first, then newest. */
export function rankRelated(subject: ImageSummary, candidates: ImageSummary[]): ImageSummary[] {
  const tags = new Set(subject.tags)
  return candidates
    .filter((c) => c.id !== subject.id)
    .map((c) => ({ c, n: c.tags.filter((t) => tags.has(t)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || capturedTime(b.c) - capturedTime(a.c))
    .map((x) => x.c)
}

export function capturedTime(i: { captured_at: string | null; created_at?: string }): number {
  // Gap 4 in 06: null captured_at falls back to created_at.
  const s = i.captured_at ?? i.created_at
  return s ? Date.parse(s) : 0
}

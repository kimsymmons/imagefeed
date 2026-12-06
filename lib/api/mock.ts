// Mock adapter: deterministic fake library for development and demos.
// Images are generated SVGs, so the mock needs no network and touches no real data.
import { rankRelated, type ImageApi, type ImageDetail, type ImageSummary, type Page } from './types'

const TAGS = [
  'checkout', 'onboarding', 'navigation', 'empty state', 'typography', 'dashboard', 'form',
  'modal', 'card', 'settings', 'search', 'pricing', 'illustration', 'dark mode', 'map',
  'chart', 'login', 'profile', 'list', 'toast', 'architecture', 'interior', 'plant', 'street',
]
const DEVICES = ['iphone', 'ipad', 'mac']
const RATIOS: [number, number][] = [
  [1179, 2556], [1290, 2796], [2048, 2732], [2732, 2048], [2880, 1800], [1440, 900],
  [3000, 2000], [2000, 3000], [3000, 3000], [2400, 1600],
]
const TOTAL = 520

function rng(seed: number) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

/** A fake screenshot or photo as an SVG data URL. */
function art(i: number, w: number, h: number, kind: string): string {
  const r = rng(i * 97 + 13)
  const hue = Math.floor(r() * 360)
  const hue2 = (hue + 40 + Math.floor(r() * 80)) % 360
  const W = 480
  const H = Math.round((W * h) / w)
  let body = ''
  if (kind === 'screenshot') {
    const light = r() < 0.5
    const bg = light ? `hsl(${hue} 20% 95%)` : `hsl(${hue} 15% 12%)`
    const ink = light ? `hsl(${hue} 15% 20%)` : `hsl(${hue} 10% 85%)`
    body = `<rect width="${W}" height="${H}" fill="${bg}"/>`
    body += `<rect x="24" y="28" width="${W * 0.45}" height="14" rx="7" fill="${ink}" opacity=".85"/>`
    let y = 64
    while (y < H - 40) {
      const t = r()
      if (t < 0.3) {
        const ch = 60 + r() * 140
        body += `<rect x="24" y="${y}" width="${W - 48}" height="${ch}" rx="14" fill="hsl(${hue2} 60% ${light ? 75 : 35}%)"/>`
        y += ch + 16
      } else if (t < 0.5) {
        body += `<rect x="24" y="${y}" width="${120 + r() * 120}" height="40" rx="20" fill="hsl(${hue} 70% 50%)"/>`
        y += 56
      } else {
        for (let k = 0; k < 3; k++) body += `<rect x="24" y="${y + k * 18}" width="${(W - 48) * (0.5 + r() * 0.5)}" height="8" rx="4" fill="${ink}" opacity=".35"/>`
        y += 64
      }
    }
  } else {
    body = `<defs><linearGradient id="g" x1="0" y1="0" x2="${r()}" y2="1"><stop offset="0" stop-color="hsl(${hue} 45% 60%)"/><stop offset="1" stop-color="hsl(${hue2} 35% 22%)"/></linearGradient></defs>`
    body += `<rect width="${W}" height="${H}" fill="url(#g)"/>`
    for (let k = 0; k < 4; k++) body += `<circle cx="${r() * W}" cy="${r() * H}" r="${30 + r() * 120}" fill="hsl(${hue2} 40% ${20 + r() * 50}%)" opacity=".5"/>`
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${body}</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function build(): ImageDetail[] {
  const r = rng(7)
  const now = Date.parse('2026-12-06T20:00:00Z')
  const out: ImageDetail[] = []
  for (let i = 0; i < TOTAL; i++) {
    const [w, h] = RATIOS[Math.floor(r() * RATIOS.length)]
    const device = w > h && w >= 2400 ? 'mac' : DEVICES[Math.floor(r() * DEVICES.length)]
    const kind = r() < 0.75 ? 'screenshot' : 'photo'
    const n = 1 + Math.floor(r() * 4)
    const tags = Array.from(new Set(Array.from({ length: n }, () => TAGS[Math.floor(r() * TAGS.length)])))
    const id = `mock-${String(i).padStart(4, '0')}`
    const captured = new Date(now - i * 3_600_000 * (1 + r() * 6)).toISOString()
    out.push({
      id,
      title: `${tags[0][0].toUpperCase()}${tags[0].slice(1)} ${kind} ${i + 1}`,
      thumb_url: art(i, w, h, kind),
      url_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      width: w,
      height: h,
      kind,
      device,
      captured_at: captured,
      captured_tz: 'Europe/London',
      content_type: kind === 'screenshot' ? 'ui' : 'photo',
      tags,
      free_tags: [],
      colours: [],
      description: null,
      ocr_text: null,
      source_app: null,
      original_url: art(i, w, h, kind),
      status: 'kept',
      prompt_version: 1,
      classification: null,
      created_at: captured,
    })
  }
  return out
}

let DB: ImageDetail[] | null = null
const db = () => (DB ??= build())
const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms)
    signal?.addEventListener('abort', () => (clearTimeout(t), rej(new DOMException('Aborted', 'AbortError'))))
  })
const summary = (d: ImageDetail): ImageSummary => {
  const { description, ocr_text, source_app, original_url, status, prompt_version, classification, created_at, ...s } = d
  return s
}

export const mockApi: ImageApi = {
  source: 'mock',
  async listImages({ cursor, limit = 60, filters, signal }) {
    await wait(250, signal)
    const all = db().filter(
      (d) => (!filters?.device || d.device === filters.device) && (!filters?.kind || d.kind === filters.kind),
    )
    const start = cursor ? Number(cursor) : 0
    const results = all.slice(start, start + limit).map(summary)
    const next = start + limit < all.length ? String(start + limit) : null
    return { results, next_cursor: next } satisfies Page
  },
  async getImage(id, signal) {
    await wait(120, signal)
    const d = db().find((x) => x.id === id)
    if (!d) throw new Error('not_found')
    return d
  },
  async related(image, opts) {
    await wait(200, opts?.signal)
    return rankRelated(image, db().map(summary)).slice(0, opts?.limit ?? 60)
  },
  async refresh(images) {
    const exp = new Date(Date.now() + 3_600_000).toISOString()
    return images.map((i) => ({ ...i, url_expires_at: exp }))
  },
  async search(q, opts) {
    await wait(400, opts?.signal)
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return db()
      .filter((d) => (!opts?.filters?.device || d.device === opts.filters.device) && (!opts?.filters?.kind || d.kind === opts.filters.kind))
      .map((d) => {
        const hay = `${d.title} ${d.tags.join(' ')}`.toLowerCase()
        const hits = words.filter((w) => hay.includes(w)).length
        return { d, score: hits / words.length }
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, opts?.limit ?? 100)
      .map((x) => ({ ...summary(x.d), score: x.score }))
  },
  async vocabulary() {
    return { prompt_version: 1, tags: TAGS, content_types: ['ui', 'photo'], devices: DEVICES, kinds: ['screenshot', 'photo'] }
  },
}

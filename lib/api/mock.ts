// Mock adapter: a fake library for development and demos.
// Images are Kim's own work from kimsymmons.garden, cropped square and shrunk to 96 px
// (public/mock/kim). Tags are spread so the newest 360 images give tag counts from 1 to 32
// and beyond, so the tag cloud shows rings of every size (Kim, 2026-12-07).
import { rankRelated, type ImageApi, type ImageDetail, type ImageSummary, type Page } from './types'

const PICTURES = ['avatars', 'award-badges-2025-2026', 'bottom-buttons', 'buttons', 'calendar', 'card-orb', 'card-phone-on-sofa-wide', 'ceo-portrait', 'chat-row-1', 'chat-row-2', 'chat-row-3', 'chat-row-4', 'chat-row-5', 'chat-row-6', 'chat-row-7', 'chat-row-8', 'chat-row-9', 'design-system-sheet', 'gold-clock-big', 'gold-clock-on-wall-shelf', 'hero-film-frame-crowd-running', 'hero-phone-mockup-on-desk', 'hero-phone-on-leather-sofa', 'journeys-accounting-and-tax-sheet', 'log-home', 'member-ask-interaction-mode-diagram', 'mockup-band-wallpaper-phone', 'moebius', 'moebius-taking-flight', 'moebius-the-finishing-touch', 'order-tracking', 'osc-pattern-diagram', 'osc-strip-1-question-screen-types', 'osc-strip-2-question-screen-states', 'osc-strip-3-checkpoint-information-success-screens', 'osc-strip-4-home-motion-and-nudge-screens', 'osc-strip-5-motion-entry-points-and-bottom-sheets', 'phone-01-gauge', 'phone-03-home-setup-progress-bar', 'phone-03-servos-stats-network', 'phone-04-diagnostics', 'phone-04-home-get-setup-pill', 'phone-05-home-progress-card-on-top', 'phone-07-home-progress-pinned-above-nav', 'phone-10-home-business-setup-tabs', 'phone-11-home-business-setup-card', 'phone-12-home-journey-question', 'phone-13-home-setup-gauge', 'phone-account', 'phone-balance', 'phone-graceful-fallback', 'phone-home', 'phone-tax-pot', 'phone-your-routines', 'planets', 'product-collage', 'quote-face-chef', 'quote-face-startup', 'quote-face-suit', 'research-function-diagram', 'team-organisation-chart', 'teams-phone-angled-on-blue', 'three-phones-lock-screen-chat-invoice', 'two-phones-account-details-and-home', 'weather-today', 'web-app-screenshot']

/** Tag, how many of the newest 360 images carry it, and which pictures it suits. */
const TAG_PLAN: [string, number, RegExp][] = [
  ['interface', 32, /phone|screen|app|chat|osc|web/],
  ['phone', 27, /phone/],
  ['banking', 23, /balance|account|tax|pot|invoice|business/],
  ['onboarding', 19, /setup|journey|osc|question/],
  ['chat', 16, /chat|ask|assist|routines/],
  ['illustration', 14, /moebius|quote|ceo|planets|avatars/],
  ['motion', 12, /motion|nudge|bottom|buttons|gauge/],
  ['diagram', 10, /diagram|chart|organisation|research|pattern/],
  ['portrait', 8, /quote-face|ceo|avatars/],
  ['hardware', 7, /gold-clock|servos|diagnostics|gauge/],
  ['product shot', 6, /hero|sofa|desk|teams|three|two/],
  ['design system', 5, /design-system|sheet|buttons/],
  ['dark mode', 5, /web-app|log|film/],
  ['progress', 4, /progress|gauge/],
  ['calendar', 3, /calendar|order/],
  ['weather', 3, /weather/],
  ['typography', 2, /award|sheet/],
  ['clock', 2, /clock/],
  ['dashboard', 2, /web-app|collage/],
  ['empty state', 1, /fallback/],
  ['navigation', 1, /nav|tabs/],
  ['inbox', 1, /orb|card/],
  ['photo', 1, /film|sofa/],
  ['pattern', 1, /pattern|wallpaper/],
]
const TAGS = TAG_PLAN.map(([t]) => t)
const DEVICES = ['iphone', 'ipad', 'mac']
const TOTAL = 520
const SAMPLE = 360
const POOL = 80
const LONE = new Set(['photo', 'pattern'])

function rng(seed: number) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

const pictureUrl = (name: string) => `/mock/kim/${name}.jpg`
const titleOf = (name: string) => name.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase())

function build(): ImageDetail[] {
  const r = rng(7)
  const now = Date.parse('2026-12-06T20:00:00Z')
  const pics = Array.from({ length: TOTAL }, (_, i) => PICTURES[(i * 7) % PICTURES.length])
  const tags: string[][] = pics.map(() => [])

  // Give each tag exactly its planned count among the newest SAMPLE images,
  // preferring pictures it suits, then any others. Tags share a pool of POOL images,
  // so most images carry two to four tags and the tags link up, as real ones do.
  // LONE tags sit outside the pool, with no links, to show the outer ring.
  for (const [tag, count, suits] of TAG_PLAN) {
    const fit = [] as number[]
    const rest = [] as number[]
    const [from, to] = LONE.has(tag) ? [POOL, SAMPLE] : [0, POOL]
    for (let i = from; i < to; i++) (suits.test(pics[i]) ? fit : rest).push(i)
    const shuffle = (xs: number[]) => xs.map((x) => [r(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1])
    for (const i of [...shuffle(fit), ...shuffle(rest)].slice(0, count)) tags[i].push(tag)
  }
  // Older images, and any left bare, take the tags they suit most, up to two.
  for (let i = 0; i < TOTAL; i++) {
    if (tags[i].length && i < SAMPLE) continue
    if (i < SAMPLE) {
      tags[i].push('interface')
      continue
    }
    tags[i] = TAG_PLAN.filter(([, , suits]) => suits.test(pics[i])).slice(0, 2).map(([t]) => t)
    if (!tags[i].length) tags[i] = ['interface']
  }

  return pics.map((name, i) => {
    const photo = /hero|sofa|desk|film|wallpaper|teams|ceo|shelf/.test(name)
    const captured = new Date(now - i * 3_600_000 * (1 + r() * 6)).toISOString()
    const url = pictureUrl(name)
    return {
      id: `mock-${String(i).padStart(4, '0')}`,
      title: titleOf(name),
      thumb_url: url,
      url_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      width: 96,
      height: 96,
      kind: photo ? 'photo' : 'screenshot',
      device: DEVICES[Math.floor(r() * DEVICES.length)],
      captured_at: captured,
      captured_tz: 'Europe/London',
      content_type: photo ? 'photo' : 'ui',
      tags: tags[i],
      free_tags: [],
      colours: [],
      description: null,
      ocr_text: null,
      source_app: null,
      original_url: url,
      status: 'kept',
      prompt_version: 1,
      classification: null,
      created_at: captured,
    } satisfies ImageDetail
  })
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

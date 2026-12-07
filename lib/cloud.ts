// Tag cloud model: which tags to show, how they link, and where they sit.
// Pure functions, no DOM, so the layout is the same on every load.
import type { ImageSummary } from './api'

export const THUMB = 64 // square thumbnail, px
const STEP = 46 // distance between neighbours on a ring: about THUMB × 0.7, so each overlaps the next by a third
const RING_MIN = 56
const MAX_TAGS = 24
export const RING_MAX = 12

export type CloudNode = {
  tag: string
  count: number // images in the loaded set carrying this tag
  items: ImageSummary[] // newest first, at most RING_MAX
  ring: number // ring radius, px
  reach: number // ring plus half a thumbnail's diagonal: the node's footprint
  x: number
  y: number
}
export type CloudEdge = { a: number; b: number; w: number }
export type Cloud = { nodes: CloudNode[]; edges: CloudEdge[]; maxW: number; minW: number }

export function buildCloud(images: ImageSummary[]): Cloud {
  const byTag = new Map<string, ImageSummary[]>()
  for (const im of images) for (const t of new Set(im.tags)) (byTag.get(t) ?? byTag.set(t, []).get(t)!).push(im)

  const top = [...byTag.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .slice(0, MAX_TAGS)
  const index = new Map(top.map(([t], i) => [t, i]))

  const nodes: CloudNode[] = top.map(([tag, list]) => {
    const n = Math.min(RING_MAX, list.length)
    const ring = Math.max(RING_MIN, (n * STEP) / (2 * Math.PI))
    return { tag, count: list.length, items: list.slice(0, RING_MAX), ring, reach: ring + THUMB * 0.71, x: 0, y: 0 }
  })

  // Co-occurrence: how many images carry both tags.
  const pair = new Map<string, CloudEdge>()
  for (const im of images) {
    const ids = [...new Set(im.tags)].map((t) => index.get(t)).filter((i): i is number => i !== undefined).sort((a, b) => a - b)
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const k = `${ids[i]}:${ids[j]}`
        const e = pair.get(k) ?? pair.set(k, { a: ids[i], b: ids[j], w: 0 }).get(k)!
        e.w++
      }
  }

  // Keep the strongest links only, or every tag joins every other and the lines say nothing.
  // Each tag keeps its strongest link; beyond that, the top 2 × tags links overall.
  const all = [...pair.values()].sort((a, b) => b.w - a.w)
  const keep = new Set(all.slice(0, nodes.length * 2))
  nodes.forEach((_, i) => {
    const best = all.find((e) => e.a === i || e.b === i)
    if (best) keep.add(best)
  })
  const edges = all.filter((e) => keep.has(e))
  const ws = edges.map((e) => e.w)
  const cloud = { nodes, edges, maxW: Math.max(1, ...ws), minW: Math.min(...ws, 1) }
  layout(cloud)
  return cloud
}

/** A small force layout: linked tags pull together, every tag keeps clear of the others. */
function layout({ nodes, edges, maxW }: Cloud) {
  const golden = Math.PI * (3 - Math.sqrt(5))
  nodes.forEach((n, i) => {
    const d = 140 * Math.sqrt(i)
    n.x = d * Math.cos(i * golden)
    n.y = d * Math.sin(i * golden)
  })
  const ITER = 600
  for (let it = 0; it < ITER; it++) {
    const alpha = 1 - it / ITER
    // Links: pull towards touching distance, harder for stronger links.
    for (const e of edges) {
      const p = nodes[e.a]
      const q = nodes[e.b]
      const dx = q.x - p.x
      const dy = q.y - p.y
      const d = Math.hypot(dx, dy) || 1
      const target = p.reach + q.reach + 48
      const f = ((d - target) / d) * 0.04 * alpha * (0.3 + 0.7 * (e.w / maxW))
      p.x += dx * f
      p.y += dy * f
      q.x -= dx * f
      q.y -= dy * f
    }
    // Spacing: soft push within twice the footprint, hard stop at touching.
    for (let i = 0; i < nodes.length; i++)
      for (let j = i + 1; j < nodes.length; j++) {
        const p = nodes[i]
        const q = nodes[j]
        let dx = q.x - p.x
        let dy = q.y - p.y
        let d = Math.hypot(dx, dy)
        if (d < 0.01) (dx = 1), (dy = 0), (d = 1)
        const min = p.reach + q.reach + 36
        let push = 0
        if (d < min) push = (min - d) / 2
        else if (d < min * 1.6) push = ((min * 1.6 - d) / 2) * 0.05 * alpha
        if (push) {
          const ux = dx / d
          const uy = dy / d
          p.x -= ux * push
          p.y -= uy * push
          q.x += ux * push
          q.y += uy * push
        }
      }
    // Gravity keeps the cloud round.
    for (const n of nodes) {
      n.x *= 1 - 0.01 * alpha
      n.y *= 1 - 0.01 * alpha
    }
  }
}

export function bounds(nodes: CloudNode[]) {
  if (!nodes.length) return { x: 0, y: 0, w: 1, h: 1 }
  const x0 = Math.min(...nodes.map((n) => n.x - n.reach))
  const y0 = Math.min(...nodes.map((n) => n.y - n.reach))
  const x1 = Math.max(...nodes.map((n) => n.x + n.reach))
  const y1 = Math.max(...nodes.map((n) => n.y + n.reach))
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

// Tag cloud model: which tags to show, how they link, and where they sit.
// Pure functions, no DOM, so the layout is the same on every load.
import type { ImageSummary } from './api'

export const THUMB = 40 // square thumbnail, px
const STEP = 27 // distance between neighbours on a ring: about THUMB × 0.68, so each overlaps the next by a third
const RING_MIN = 40
const MAX_TAGS = 24
export const RING_MAX = 32 // the ring grows with its images up to this many (Kim, 2026-12-07)

export type CloudNode = {
  tag: string
  count: number // images in the loaded set carrying this tag (orders tags; not shown)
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
  spiral(nodes, all)
  return cloud
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5)) // 137.5°, the sunflower angle
const GAP = 72 // clear space between neighbouring tags, px

/**
 * Golden-angle spiral (Vogel's sunflower): slot s sits at angle s × 137.5°, as close to the
 * centre as it can without touching a tag already placed. The best-linked tag takes the
 * centre; each next slot goes to the tag most strongly linked to the tags already near it,
 * so related tags settle side by side while the whole keeps the spiral's even spread.
 */
function spiral(nodes: CloudNode[], pairs: CloudEdge[]) {
  const n = nodes.length
  if (!n) return
  const w = Array.from({ length: n }, () => new Float64Array(n))
  for (const e of pairs) w[e.a][e.b] = w[e.b][e.a] = e.w
  const total = (i: number) => w[i].reduce((a, b) => a + b, 0)
  const meanReach = nodes.reduce((a, x) => a + x.reach, 0) / n
  const c = meanReach + GAP / 2 // spiral scale: one tag's footprint per √slot

  const placed: number[] = []
  const free = new Set(nodes.map((_, i) => i))
  for (let s = 0; s < n; s++) {
    const angle = s * GOLDEN
    const ux = Math.cos(angle)
    const uy = Math.sin(angle)
    const guessR = c * Math.sqrt(s)
    // Choose the tag: strongest links to placed tags, nearer ones counting for more.
    let best = -1
    let bestScore = -1
    for (const i of free) {
      let score = 0
      if (!placed.length) score = total(i)
      else
        for (const j of placed) {
          const d = Math.hypot(nodes[j].x - ux * guessR, nodes[j].y - uy * guessR)
          score += w[i][j] / (1 + d / c)
        }
      if (score > bestScore || (score === bestScore && nodes[i].count > nodes[best].count)) {
        best = i
        bestScore = score
      }
    }
    // Place it: start on the spiral, step outward along the ray until clear of every placed tag.
    const node = nodes[best]
    let r = guessR
    for (let tries = 0; tries < 400; tries++) {
      const x = ux * r
      const y = uy * r
      if (placed.every((j) => Math.hypot(nodes[j].x - x, nodes[j].y - y) >= nodes[j].reach + node.reach + GAP)) break
      r += 8
    }
    node.x = ux * r
    node.y = uy * r
    placed.push(best)
    free.delete(best)
  }
}

/**
 * A link as a gentle arc, bowed away from the centre so the links read as orbits.
 * It starts and ends at the rings' outer edge rather than crossing into them.
 */
export function arc(p: CloudNode, q: CloudNode, bend = 0.18): string {
  const mx = (p.x + q.x) / 2
  const my = (p.y + q.y) / 2
  const dx = q.x - p.x
  const dy = q.y - p.y
  const len = Math.hypot(dx, dy) || 1
  let nx = -dy / len
  let ny = dx / len
  if (nx * mx + ny * my < 0) (nx = -nx), (ny = -ny)
  const cx = mx + nx * len * bend
  const cy = my + ny * len * bend
  const end = (o: CloudNode) => {
    const ex = cx - o.x
    const ey = cy - o.y
    const d = Math.hypot(ex, ey) || 1
    return [o.x + (ex / d) * o.reach, o.y + (ey / d) * o.reach]
  }
  const [ax, ay] = end(p)
  const [bx, by] = end(q)
  const f = (v: number) => v.toFixed(1)
  return `M${f(ax)} ${f(ay)}Q${f(cx)} ${f(cy)} ${f(bx)} ${f(by)}`
}

export function bounds(nodes: CloudNode[]) {
  if (!nodes.length) return { x: 0, y: 0, w: 1, h: 1 }
  const x0 = Math.min(...nodes.map((n) => n.x - n.reach))
  const y0 = Math.min(...nodes.map((n) => n.y - n.reach))
  const x1 = Math.max(...nodes.map((n) => n.x + n.reach))
  const y1 = Math.max(...nodes.map((n) => n.y + n.reach))
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

// Tag cloud model: which tags to show, how they link, and where they sit.
// Pure functions, no DOM, so the layout is the same on every load.
import type { ImageSummary } from './api'

export const THUMB = 40 // square thumbnail, px
const STEP = 27 // distance between neighbours on a ring: about THUMB × 0.68, so each overlaps the next by a third
const RING_MIN = 56 // keeps even a one-image ring clear of its name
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
  spiral(nodes, all, edges)
  return cloud
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5)) // 137.5°, the sunflower angle
const GAP = 72 // clear space between neighbouring tags, px

/**
 * Golden-angle spiral (Vogel's sunflower): slot s sits at angle s × 137.5°, as close to the
 * centre as it can without touching a tag already placed.
 *
 * Which tag takes which slot is chosen in two steps. First a greedy pass: the best-linked tag
 * takes the centre, and each next slot goes to the tag most linked to the tags already near it.
 * Then the order is improved by swapping pairs of tags, keeping any swap that leaves fewer
 * links crossing (Kim, 2026-12-07: fewest overlapping lines), then shorter links.
 */
function spiral(nodes: CloudNode[], pairs: CloudEdge[], shown: CloudEdge[]) {
  const n = nodes.length
  if (!n) return
  const w = Array.from({ length: n }, () => new Float64Array(n))
  for (const e of pairs) w[e.a][e.b] = w[e.b][e.a] = e.w
  const total = (i: number) => w[i].reduce((a, b) => a + b, 0)
  const meanReach = nodes.reduce((a, x) => a + x.reach, 0) / n
  const c = meanReach + GAP / 2 // spiral scale: one tag's footprint per √slot

  // Positions for a given order: order[s] is the tag in slot s.
  const place = (order: number[]) => {
    const xs = new Float64Array(n)
    const ys = new Float64Array(n)
    for (let s = 0; s < n; s++) {
      const node = nodes[order[s]]
      const ux = Math.cos(s * GOLDEN)
      const uy = Math.sin(s * GOLDEN)
      let r = c * Math.sqrt(s)
      for (let tries = 0; tries < 400; tries++) {
        let clear = true
        for (let t = 0; t < s; t++) {
          const j = order[t]
          if (Math.hypot(xs[j] - ux * r, ys[j] - uy * r) < nodes[j].reach + node.reach + GAP) {
            clear = false
            break
          }
        }
        if (clear) break
        r += 8
      }
      xs[order[s]] = ux * r
      ys[order[s]] = uy * r
    }
    return { xs, ys }
  }

  // Score: crossings of the links that are drawn first, then their weighted length.
  const score = ({ xs, ys }: { xs: Float64Array; ys: Float64Array }) => {
    let crossings = 0
    for (let i = 0; i < shown.length; i++)
      for (let j = i + 1; j < shown.length; j++) {
        const e = shown[i]
        const f = shown[j]
        if (e.a === f.a || e.a === f.b || e.b === f.a || e.b === f.b) continue
        if (cross(xs[e.a], ys[e.a], xs[e.b], ys[e.b], xs[f.a], ys[f.a], xs[f.b], ys[f.b])) crossings++
      }
    let length = 0
    for (const e of shown) length += e.w * Math.hypot(xs[e.a] - xs[e.b], ys[e.a] - ys[e.b])
    return crossings * 1e6 + length
  }

  // Greedy starting order.
  const order: number[] = []
  const free = new Set(nodes.map((_, i) => i))
  const start = place(nodes.map((_, i) => i)) // only used for rough distances below
  for (let s = 0; s < n; s++) {
    const gx = Math.cos(s * GOLDEN) * c * Math.sqrt(s)
    const gy = Math.sin(s * GOLDEN) * c * Math.sqrt(s)
    let best = -1
    let bestScore = -1
    for (const i of free) {
      let sc = 0
      if (!order.length) sc = total(i)
      else for (const j of order) sc += w[i][j] / (1 + Math.hypot(start.xs[j] - gx, start.ys[j] - gy) / c)
      if (sc > bestScore || (sc === bestScore && best >= 0 && nodes[i].count > nodes[best].count)) {
        best = i
        bestScore = sc
      }
    }
    order.push(best)
    free.delete(best)
    // Keep rough positions current for the next slot's distances.
    const p = place([...order, ...free])
    start.xs.set(p.xs)
    start.ys.set(p.ys)
  }

  // Improve by pair swaps until no swap helps (bounded).
  let pos = place(order)
  let current = score(pos)
  for (let pass = 0; pass < 8; pass++) {
    let improved = false
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++) {
        ;[order[a], order[b]] = [order[b], order[a]]
        const p = place(order)
        const sc = score(p)
        if (sc < current - 1e-6) {
          current = sc
          pos = p
          improved = true
        } else [order[a], order[b]] = [order[b], order[a]]
      }
    if (!improved) break
  }
  nodes.forEach((node, i) => {
    node.x = pos.xs[i]
    node.y = pos.ys[i]
  })
}

/** Do segments p1–p2 and p3–p4 cross (proper intersection)? */
function cross(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number) {
  const d = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  const d1 = d(x3, y3, x4, y4, x1, y1)
  const d2 = d(x3, y3, x4, y4, x2, y2)
  const d3 = d(x1, y1, x2, y2, x3, y3)
  const d4 = d(x1, y1, x2, y2, x4, y4)
  return d1 * d2 < 0 && d3 * d4 < 0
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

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
  return cloud
}

const GAP = 72 // clear space between neighbouring tags, px
const LABEL_K = 0.4 // the zoom the whole cloud usually fits at; labels keep a readable size, so need more room when zoomed out

/** Room a tag needs along its ring: its image ring or its name, whichever is wider, plus a gap. */
function room(n: CloudNode) {
  const label = (n.tag.length * 7 + 28) / LABEL_K
  return Math.max(2 * n.reach, label) + GAP
}

export type Pt = { x: number; y: number; reach: number }
export type Layout = { xs: number[]; ys: number[]; depth: number[]; radii: number[] }

/** The tag with the most links shown, then the heaviest links: the default centre. */
export function mostConnected({ nodes, edges }: Cloud): number {
  let best = 0
  let bestKey = -1
  nodes.forEach((_, i) => {
    let deg = 0
    let w = 0
    for (const e of edges) if (e.a === i || e.b === i) (deg++, (w += e.w))
    const key = deg * 1e6 + w
    if (key > bestKey) (best = i), (bestKey = key)
  })
  return best
}

/**
 * Rings of connection distance (Kim, 2026-12-07). The focus tag sits at the centre; the tags
 * linked to it form the first ring; tags linked to those form the next, and so on. Tags with
 * no path to the focus sit on the outermost ring.
 *
 * Within a ring each tag sits as near as it can to the angle of the tag that brought it in
 * (its strongest link one ring inward), so links run outward and seldom cross.
 */
export function radial({ nodes, edges }: Cloud, focus: number): Layout {
  const n = nodes.length
  const xs = new Array<number>(n).fill(0)
  const ys = new Array<number>(n).fill(0)
  const depth = new Array<number>(n).fill(-1)
  const parent = new Array<number>(n).fill(-1)
  if (!n) return { xs, ys, depth, radii: [] }
  const adj = nodes.map(() => [] as { j: number; w: number }[])
  for (const e of edges) adj[e.a].push({ j: e.b, w: e.w }), adj[e.b].push({ j: e.a, w: e.w })

  // Breadth-first from the focus; each tag's parent is its strongest link one ring inward.
  depth[focus] = 0
  let frontier = [focus]
  const levels: number[][] = [[focus]]
  while (frontier.length) {
    const next: number[] = []
    for (const i of frontier)
      for (const { j } of adj[i])
        if (depth[j] < 0) {
          depth[j] = depth[i] + 1
          next.push(j)
        }
    for (const j of next) {
      let best = -1
      let bw = -1
      for (const { j: k, w } of adj[j]) if (depth[k] === depth[j] - 1 && w > bw) (best = k), (bw = w)
      parent[j] = best
    }
    if (next.length) levels.push(next)
    frontier = next
  }
  const loose = nodes.map((_, i) => i).filter((i) => depth[i] < 0)
  if (loose.length) {
    loose.sort((a, b) => nodes[b].count - nodes[a].count)
    loose.forEach((i) => (depth[i] = levels.length))
    levels.push(loose)
  }

  const angle = new Array<number>(n).fill(0)
  const radii: number[] = [0]
  let prevR = 0
  let prevReach = nodes[focus].reach
  for (let k = 1; k < levels.length; k++) {
    const ring = levels[k]
    const maxReach = Math.max(...ring.map((i) => nodes[i].reach))
    const span = ring.reduce((t, i) => t + room(nodes[i]), 0)
    const r = Math.max(prevR + prevReach + maxReach + GAP * 1.5, span / (2 * Math.PI))
    radii.push(r)

    // Order: by the angle of each tag's parent; the first ring chains strongest links side by side.
    let order: number[]
    const want = new Map<number, number>()
    if (k === 1) {
      order = []
      const left = new Set(ring)
      let cur = ring.reduce((a, b) => (weight(adj, focus, b) > weight(adj, focus, a) ? b : a))
      while (left.size) {
        order.push(cur)
        left.delete(cur)
        if (!left.size) break
        let nx = -1
        let nw = -1
        for (const j of left) {
          const w = weight(adj, cur, j) * 10 + weight(adj, focus, j)
          if (w > nw) (nx = j), (nw = w)
        }
        cur = nx
      }
    } else {
      for (const i of ring) want.set(i, parent[i] >= 0 ? angle[parent[i]] : 0)
      order = [...ring].sort((a, b) => norm(want.get(a)!) - norm(want.get(b)!) || nodes[b].count - nodes[a].count)
    }

    // Lay the ring out evenly, each tag given room in proportion to its size.
    const widths = order.map((i) => room(nodes[i]) / r)
    const spare = Math.max(0, 2 * Math.PI - widths.reduce((t, w) => t + w, 0)) / order.length
    const base: number[] = []
    let t = 0
    order.forEach((_, idx) => {
      if (idx) t += (widths[idx - 1] + widths[idx]) / 2 + spare
      base.push(t)
    })
    // Turn the ring so tags sit as near their parents as they can (circular mean of the offsets).
    let offset = -Math.PI / 2
    if (k > 1 && want.size) {
      let sx = 0
      let sy = 0
      order.forEach((i, idx) => {
        const d = want.get(i)! - base[idx]
        sx += Math.cos(d)
        sy += Math.sin(d)
      })
      offset = Math.atan2(sy, sx)
    } else if (k === 1) offset = -Math.PI / 2 - base[base.length - 1] / 2
    order.forEach((i, idx) => {
      angle[i] = base[idx] + offset
      xs[i] = r * Math.cos(angle[i])
      ys[i] = r * Math.sin(angle[i])
    })
    prevR = r
    prevReach = maxReach
  }
  return { xs, ys, depth, radii }
}

function weight(adj: { j: number; w: number }[][], a: number, b: number) {
  return adj[a].find((x) => x.j === b)?.w ?? 0
}
const norm = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)

/**
 * A link as a gentle arc, bowed away from the centre so the links read as orbits.
 * It starts and ends at the rings' outer edge rather than crossing into them.
 */
export function arc(p: Pt, q: Pt, bend = 0.18): string {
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
  const end = (o: Pt) => {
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

export function bounds(nodes: Pt[]) {
  if (!nodes.length) return { x: 0, y: 0, w: 1, h: 1 }
  const x0 = Math.min(...nodes.map((n) => n.x - n.reach))
  const y0 = Math.min(...nodes.map((n) => n.y - n.reach))
  const x1 = Math.max(...nodes.map((n) => n.x + n.reach))
  const y1 = Math.max(...nodes.map((n) => n.y + n.reach))
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

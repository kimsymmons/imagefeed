'use client'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api, type ImageSummary } from '@/lib/api'
import { arc, bounds, buildCloud, mostConnected, radial, THUMB, type Cloud } from '@/lib/cloud'
import { prefersReducedMotion } from '@/lib/motion'
import styles from './TagCloud.module.css'

// The cloud reads a sample of the library, not all of it: each page is one n8n execution.
const PAGE = 60
const MAX_IMAGES = 360
const FRESH_FOR = 50 * 60_000 // signed URLs last an hour; reload before they lapse

const PULL_REACH = 72 // screen px around the pointer within which images are drawn in
const PULL_MAX = 10 // the furthest an image moves, screen px
const REFOCUS_MS = 900 // tags swing to their new rings
const BIG = 2 // a ring under the pointer doubles
const PICK_ZOOM = 2 // a picked tag: the view zooms in twice as far
const PUSH_GAP = 24 // clear space kept round an enlarged ring, px

let cache: { at: number; images: ImageSummary[] } | null = null

type View = { x: number; y: number; k: number }

export function TagCloud({
  onOpen,
  hiddenId,
  paused,
}: {
  onOpen: (item: ImageSummary, el: HTMLElement) => void
  hiddenId?: string
  paused: boolean
}) {
  const [images, setImages] = useState<ImageSummary[] | null>(() =>
    cache && Date.now() - cache.at < FRESH_FOR ? cache.images : null,
  )
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (images) return
    const ac = new AbortController()
    ;(async () => {
      const out: ImageSummary[] = []
      let cursor: string | null = null
      do {
        const page = await api.listImages({ cursor, limit: PAGE, signal: ac.signal })
        out.push(...page.results)
        cursor = page.next_cursor
      } while (cursor && out.length < MAX_IMAGES)
      cache = { at: Date.now(), images: out }
      setImages(out)
    })().catch((e) => {
      if (e.name === 'AbortError') return
      console.warn('Tag cloud load failed', e)
      setError(true)
    })
    return () => ac.abort()
  }, [images, attempt])

  const cloud = useMemo(() => (images ? buildCloud(images) : null), [images])

  // A broken thumbnail usually means its signed URL lapsed: fetch a fresh one, once a minute at most.
  const tried = useRef(new Map<string, number>())
  const onStale = useCallback(async (item: ImageSummary) => {
    if (Date.now() - (tried.current.get(item.id) ?? 0) < 60_000) return
    tried.current.set(item.id, Date.now())
    try {
      const [fresh] = await api.refresh([item])
      if (!fresh) return
      setImages((prev) => {
        const next = prev?.map((p) => (p.id === fresh.id ? fresh : p)) ?? null
        if (next && cache) cache = { ...cache, images: next }
        return next
      })
    } catch (e) {
      console.warn('URL refresh failed', e)
    }
  }, [])

  if (error)
    return (
      <div className={styles.stage}>
        <p className={styles.note}>
          Couldn&rsquo;t load images.{' '}
          <button
            type="button"
            className={styles.retry}
            onClick={() => {
              setError(false)
              setAttempt((n) => n + 1)
            }}
          >
            Try again
          </button>
        </p>
      </div>
    )
  if (!cloud) return <div className={styles.stage} aria-busy="true" />
  if (!cloud.nodes.length)
    return (
      <div className={styles.stage}>
        <p className={styles.note}>No tags yet.</p>
      </div>
    )
  return <Stage cloud={cloud} onOpen={onOpen} onStale={onStale} hiddenId={hiddenId} paused={paused} />
}

function Stage({
  cloud,
  onOpen,
  onStale,
  hiddenId,
  paused,
}: {
  cloud: Cloud
  onOpen: (item: ImageSummary, el: HTMLElement) => void
  onStale: (item: ImageSummary) => void
  hiddenId?: string
  paused: boolean
}) {
  const stage = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View | null>(null)
  const [hot, setHot] = useState<number | null>(null)
  const [big, setBig] = useState<number | null>(null)
  const cloudRef = useRef(cloud)
  cloudRef.current = cloud
  const reduced = useMemo(() => prefersReducedMotion(), [])

  // The focus tag sits at the centre; rings outward count links away from it (Kim, 2026-12-07).
  // It starts as the most connected tag; clicking a tag's name moves that tag to the centre.
  const [focus, setFocus] = useState(() => mostConnected(cloud))
  // Clicking a tag picks it (Kim, 2026-12-16): it comes to the centre, the view zooms in twice as far,
  // and tags not linked to it directly are muted and disabled. Clicking it again, or Esc, goes back.
  const [picked, setPicked] = useState(false)
  const near = useMemo(() => {
    const s = new Set([focus])
    for (const e of cloud.edges) {
      if (e.a === focus) s.add(e.b)
      if (e.b === focus) s.add(e.a)
    }
    return s
  }, [cloud, focus])
  const off = (i: number) => picked && !near.has(i)
  const target = useMemo(() => radial(cloud, focus), [cloud, focus])
  const box = useMemo(
    () => bounds(cloud.nodes.map((n, i) => ({ x: target.xs[i], y: target.ys[i], reach: n.reach }))),
    [cloud, target],
  )

  // Fit the whole cloud on screen, zoomed out, with room around it.
  const fitFor = useCallback((b: typeof box, zoomed = false): View | null => {
    const el = stage.current
    if (!el) return null
    const { width, height } = el.getBoundingClientRect()
    const pad = 96
    const k = Math.min(0.8, (width - pad * 2) / b.w, (height - pad * 2) / b.h)
    // Picked: twice as close, the picked tag (always at 0,0) in the middle of the screen.
    if (zoomed) return { k: k * PICK_ZOOM, x: width / 2, y: height / 2 }
    return { k, x: width / 2 - (b.x + b.w / 2) * k, y: height / 2 - (b.y + b.h / 2) * k }
  }, [])
  const pickedRef = useRef(picked)
  pickedRef.current = picked
  const boxRef = useRef(box)
  boxRef.current = box
  useLayoutEffect(() => {
    const fit = () => setView(fitFor(boxRef.current, pickedRef.current))
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [fitFor])

  // Positions on screen move to the new layout, swinging round the centre, and the view refits.
  const [pos, setPos] = useState(() => ({ xs: target.xs, ys: target.ys }))
  const posRef = useRef(pos)
  posRef.current = pos
  const viewNow = useRef(view)
  viewNow.current = view
  useEffect(() => {
    const from = posRef.current
    const vFrom = viewNow.current
    const vTo = fitFor(box, picked)
    if (reduced) {
      setPos({ xs: target.xs, ys: target.ys })
      if (vTo) setView(vTo)
      return
    }
    const polar = (x: number, y: number) => [Math.hypot(x, y), Math.atan2(y, x)]
    const a = from.xs.map((x, i) => polar(x, from.ys[i]))
    const b = target.xs.map((x, i) => polar(x, target.ys[i]))
    const t0 = performance.now()
    let raf = 0
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / REFOCUS_MS)
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2 // ease in-out
      const xs: number[] = []
      const ys: number[] = []
      a.forEach(([r0, t0a], i) => {
        const [r1, t1] = b[i]
        let d = t1 - t0a
        if (d > Math.PI) d -= 2 * Math.PI
        if (d < -Math.PI) d += 2 * Math.PI
        const r = r0 + (r1 - r0) * e
        const th = (r0 < 1 ? t1 : r1 < 1 ? t0a : t0a + d * e)
        xs.push(r * Math.cos(th))
        ys.push(r * Math.sin(th))
      })
      setPos({ xs, ys })
      if (vFrom && vTo) setView({ k: vFrom.k + (vTo.k - vFrom.k) * e, x: vFrom.x + (vTo.x - vFrom.x) * e, y: vFrom.y + (vTo.y - vFrom.y) * e })
      if (t < 1) raf = requestAnimationFrame(step)
      else setPos({ xs: target.xs, ys: target.ys })
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, picked])

  // Esc leaves the picked view (only while it is open, so Esc still means Back elsewhere).
  useEffect(() => {
    if (!picked || paused) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setPicked(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [picked, paused])

  // Wheel or two-finger scroll pans; pinch (ctrl + wheel) zooms about the pointer.
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      setView((v) => {
        if (!v) return v
        if (!e.ctrlKey) return { ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }
        const k = Math.min(2.5, Math.max(0.2, v.k * Math.exp(-e.deltaY * 0.01)))
        const px = e.clientX - r.left
        const py = e.clientY - r.top
        return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Images stay still until the pointer passes near; then each is drawn gently towards it.
  // Written straight to the elements, so moving the pointer never re-renders the cloud.
  const pulled = useRef(new Set<HTMLElement>())
  const frameId = useRef(0)
  const viewRef = useRef(view)
  viewRef.current = view
  const release = useCallback(() => {
    pulled.current.forEach((el) => (el.style.translate = ''))
    pulled.current.clear()
  }, [])
  const pull = useCallback(
    (clientX: number, clientY: number) => {
      cancelAnimationFrame(frameId.current)
      frameId.current = requestAnimationFrame(() => {
        const el = stage.current
        const v = viewRef.current
        if (!el || !v) return
        const r = el.getBoundingClientRect()
        const wx = (clientX - r.left - v.x) / v.k
        const wy = (clientY - r.top - v.y) / v.k
        const reach = PULL_REACH / v.k
        // Inside a ring? The enlarged one keeps hold until the pointer leaves its larger circle.
        const sh = shownRef.current
        const cur = bigRef.current
        let inside: number | null = null
        if (cur !== null && Math.hypot(wx - sh.xs[cur], wy - sh.ys[cur]) < cloudRef.current.nodes[cur].reach * BIG) inside = cur
        else
          cloudRef.current.nodes.forEach((n, i) => {
            if (inside === null && !offRef.current(i) && Math.hypot(wx - sh.xs[i], wy - sh.ys[i]) < n.reach) inside = i
          })
        if (inside !== cur) setBig(inside)

        const next = new Set<HTMLElement>()
        el.querySelectorAll<HTMLElement>('[data-rx]').forEach((t) => {
          const node = t.closest<HTMLElement>('[data-nx]')
          if (!node) return
          const sc = Number(node.dataset.s) || 1
          const dx = wx - Number(node.dataset.nx) - Number(t.dataset.rx) * sc
          const dy = wy - Number(node.dataset.ny) - Number(t.dataset.ry) * sc
          const d = Math.hypot(dx, dy)
          if (d >= reach) return
          // Strongest close in, fading to nothing at the edge; never more than PULL_MAX on screen.
          const f = (1 - d / reach) ** 2
          const m = Math.min(d, PULL_MAX / v.k) * f
          const ux = d ? dx / d : 0
          const uy = d ? dy / d : 0
          t.style.translate = `${(ux * m).toFixed(1)}px ${(uy * m).toFixed(1)}px`
          next.add(t)
        })
        pulled.current.forEach((t) => !next.has(t) && (t.style.translate = ''))
        pulled.current = next
      })
    },
    [],
  )
  useEffect(() => () => cancelAnimationFrame(frameId.current), [])
  useEffect(() => {
    if (paused) release()
  }, [paused, release])
  // Drag the ground to pan. Drags that start on an image still pan once they move.
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    drag.current = { x: e.clientX, y: e.clientY, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) {
      if (!paused && !reduced && e.pointerType === 'mouse') pull(e.clientX, e.clientY)
      return
    }
    release()
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved) stage.current?.setPointerCapture(e.pointerId)
    d.moved = true
    d.x = e.clientX
    d.y = e.clientY
    setView((v) => v && { ...v, x: v.x + dx, y: v.y + dy })
  }
  const onPointerUp = () => {
    // Leave `moved` readable by the click that follows, then clear.
    const d = drag.current
    setTimeout(() => {
      if (drag.current === d) drag.current = null
    })
  }
  const open = useCallback(
    (item: ImageSummary, el: HTMLElement) => {
      if (drag.current?.moved) return
      stage.current?.querySelectorAll('[data-origin]').forEach((n) => n.removeAttribute('data-origin'))
      el.setAttribute('data-origin', '')
      onOpen(item, el)
    },
    [onOpen],
  )

  // Pointer inside a ring (Kim, 2026-12-16): that tag doubles and its neighbours make room.
  const push = useMemo(() => {
    const dx = new Array<number>(cloud.nodes.length).fill(0)
    const dy = new Array<number>(cloud.nodes.length).fill(0)
    if (big === null) return { dx, dy }
    const bx = pos.xs[big]
    const by = pos.ys[big]
    const R = cloud.nodes[big].reach * BIG
    cloud.nodes.forEach((n, j) => {
      if (j === big) return
      const vx = pos.xs[j] - bx
      const vy = pos.ys[j] - by
      const d = Math.hypot(vx, vy) || 1
      const need = R + n.reach + PUSH_GAP
      if (d >= need) return
      dx[j] = (vx / d) * (need - d)
      dy[j] = (vy / d) * (need - d)
    })
    return { dx, dy }
  }, [big, pos, cloud])
  const shown = useMemo(
    () => ({ xs: pos.xs.map((x, i) => x + push.dx[i]), ys: pos.ys.map((y, i) => y + push.dy[i]) }),
    [pos, push],
  )
  const shownRef = useRef(shown)
  shownRef.current = shown
  const bigRef = useRef(big)
  const offRef = useRef(off)
  offRef.current = off
  bigRef.current = big

  const linked = useMemo(() => {
    if (hot === null) return null
    const s = new Set([hot])
    for (const e of cloud.edges) if (e.a === hot) s.add(e.b)
    else if (e.b === hot) s.add(e.a)
    return s
  }, [hot, cloud])

  const span = cloud.maxW - cloud.minW || 1
  return (
    <div
      ref={stage}
      className={`${styles.stage} ${paused ? styles.paused : ''}`}
      data-cloud
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => (release(), setBig(null))}
    >
      {view && (
        <div
          className={styles.world}
          style={
            {
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
              // Tag names stay readable when zoomed out: never under 13 px on screen.
              '--label-scale': Math.max(1, 13 / (17 * view.k)),
            } as React.CSSProperties
          }
          role="list"
          aria-label="Tags"
        >
          <svg className={styles.links} aria-hidden="true">
            {/* Faint rings mark one, two, three links from the centre. */}
            {target.radii.slice(1).map((r, k) => (
              <circle key={k} className={styles.guide} cx={0} cy={0} r={r} />
            ))}
            {cloud.edges.map((e) => {
              const t = (e.w - cloud.minW) / span
              const on = hot === null || e.a === hot || e.b === hot
              const away = picked && e.a !== focus && e.b !== focus
              return (
                <path
                  key={`${e.a}:${e.b}`}
                  d={arc(
                    { x: shown.xs[e.a], y: shown.ys[e.a], reach: cloud.nodes[e.a].reach * (e.a === big ? BIG : 1) },
                    { x: shown.xs[e.b], y: shown.ys[e.b], reach: cloud.nodes[e.b].reach * (e.b === big ? BIG : 1) },
                  )}
                  // Quiet by default (Kim, 2026-12-07): hairline to 2.5 px.
                  strokeWidth={0.5 + 1 * t}
                  strokeOpacity={away ? 0.008 : hot === null ? 0.025 + 0.06 * t : on ? 0.15 + 0.25 * t : 0.01}
                />
              )
            })}
          </svg>
          {cloud.nodes.map((n, i) => (
            <div
              key={n.tag}
              role="listitem"
              className={styles.node}
              data-nx={shown.xs[i].toFixed(1)}
              data-ny={shown.ys[i].toFixed(1)}
              data-s={i === big ? BIG : 1}
              data-big={i === big ? '' : undefined}
              data-off={off(i) ? '' : undefined}
              aria-disabled={off(i) || undefined}
              style={{
                left: pos.xs[i],
                top: pos.ys[i],
                translate: `${push.dx[i].toFixed(1)}px ${push.dy[i].toFixed(1)}px`,
                opacity: off(i) ? 0.12 : linked && !linked.has(i) ? 0.25 : 1,
              }}
            >
              <Ring
                items={n.items}
                radius={n.ring}
                hiddenId={hiddenId}
                onOpen={open}
                onStale={onStale}
                label={n.tag}
              />
              {/* Hovering the name, not the images, dims the unrelated tags; clicking it recentres. */}
              <button
                type="button"
                className={`${styles.label} glass`}
                aria-pressed={picked && i === focus}
                data-centre={i === focus ? '' : undefined}
                aria-label={i === focus ? `${n.tag}, at the centre` : `Move ${n.tag} to the centre`}
                onPointerEnter={() => setHot(i)}
                onPointerLeave={() => setHot((h) => (h === i ? null : h))}
                onClick={() => {
                  if (drag.current?.moved) return
                  setHot(null)
                  setBig(null)
                  if (picked && i === focus) return setPicked(false)
                  setFocus(i)
                  setPicked(true)
                }}
              >
                {n.tag}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const Ring = memo(function Ring({
  items,
  radius,
  hiddenId,
  onOpen,
  onStale,
  label,
}: {
  items: ImageSummary[]
  radius: number
  hiddenId?: string
  onOpen: (item: ImageSummary, el: HTMLElement) => void
  onStale: (item: ImageSummary) => void
  label: string
}) {
  const n = items.length
  return (
    <div
      className={styles.ring}
      role="list"
      aria-label={`Images tagged ${label}`}
    >
      {items.map((item, i) => {
        const a = -Math.PI / 2 + (i / n) * 2 * Math.PI
        const x = radius * Math.cos(a)
        const y = radius * Math.sin(a)
        return (
          <button
            key={item.id}
            type="button"
            role="listitem"
            className={styles.thumb}
            data-image-id={item.id}
            data-rx={x.toFixed(1)}
            data-ry={y.toFixed(1)}
            aria-label={item.title || 'Untitled image'}
            // Each sits over the one before it, round the circle.
            style={{
              left: x - THUMB / 2,
              top: y - THUMB / 2,
              zIndex: i + 1,
              visibility: item.id === hiddenId ? 'hidden' : undefined,
            }}
            onClick={(e) => onOpen(item, e.currentTarget)}
          >
            <img src={item.thumb_url} alt="" loading="lazy" decoding="async" draggable={false} onError={() => onStale(item)} />
          </button>
        )
      })}
    </div>
  )
})

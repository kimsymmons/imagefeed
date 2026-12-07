'use client'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api, type ImageSummary } from '@/lib/api'
import { arc, bounds, buildCloud, THUMB, type Cloud } from '@/lib/cloud'
import { prefersReducedMotion } from '@/lib/motion'
import styles from './TagCloud.module.css'

// The cloud reads a sample of the library, not all of it: each page is one n8n execution.
const PAGE = 60
const MAX_IMAGES = 360
const FRESH_FOR = 50 * 60_000 // signed URLs last an hour; reload before they lapse

const PULL_REACH = 72 // screen px around the pointer within which images are drawn in
const PULL_MAX = 10 // the furthest an image moves, screen px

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
  const box = useMemo(() => bounds(cloud.nodes), [cloud])

  // Fit the whole cloud on screen, and again on resize.
  const fit = useCallback(() => {
    const el = stage.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    // Open zoomed out, with room around the cloud (Kim, 2026-12-07).
    const pad = 96
    const k = Math.min(0.8, (width - pad * 2) / box.w, (height - pad * 2) / box.h)
    setView({ k, x: width / 2 - (box.x + box.w / 2) * k, y: height / 2 - (box.y + box.h / 2) * k })
  }, [box])
  useLayoutEffect(() => {
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [fit])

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
        const next = new Set<HTMLElement>()
        el.querySelectorAll<HTMLElement>('[data-wx]').forEach((t) => {
          const dx = wx - Number(t.dataset.wx)
          const dy = wy - Number(t.dataset.wy)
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
  const reduced = useMemo(() => prefersReducedMotion(), [])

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
      onPointerLeave={release}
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
            {cloud.edges.map((e) => {
              const t = (e.w - cloud.minW) / span
              const on = hot === null || e.a === hot || e.b === hot
              return (
                <path
                  key={`${e.a}:${e.b}`}
                  d={arc(cloud.nodes[e.a], cloud.nodes[e.b])}
                  // Quiet by default (Kim, 2026-12-07): hairline to 2.5 px.
                  strokeWidth={0.75 + 1.75 * t}
                  strokeOpacity={hot === null ? 0.08 + 0.22 * t : on ? 0.25 + 0.35 * t : 0.03}
                />
              )
            })}
          </svg>
          {cloud.nodes.map((n, i) => (
            <div
              key={n.tag}
              role="listitem"
              className={styles.node}
              style={{ left: n.x, top: n.y, opacity: linked && !linked.has(i) ? 0.25 : 1 }}
            >
              <Ring
                items={n.items}
                radius={n.ring}
                cx={n.x}
                cy={n.y}
                hiddenId={hiddenId}
                onOpen={open}
                onStale={onStale}
                label={n.tag}
              />
              {/* Hovering the name, not the images, dims the unrelated tags. */}
              <span
                className={`${styles.label} glass`}
                onPointerEnter={() => setHot(i)}
                onPointerLeave={() => setHot((h) => (h === i ? null : h))}
              >
                {n.tag}
              </span>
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
  cx,
  cy,
  hiddenId,
  onOpen,
  onStale,
  label,
}: {
  items: ImageSummary[]
  radius: number
  cx: number
  cy: number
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
            data-wx={(cx + x).toFixed(1)}
            data-wy={(cy + y).toFixed(1)}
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

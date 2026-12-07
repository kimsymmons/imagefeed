'use client'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api, type ImageSummary } from '@/lib/api'
import { bounds, buildCloud, THUMB, type Cloud } from '@/lib/cloud'
import styles from './TagCloud.module.css'

// The cloud reads a sample of the library, not all of it: each page is one n8n execution.
const PAGE = 60
const MAX_IMAGES = 360
const FRESH_FOR = 50 * 60_000 // signed URLs last an hour; reload before they lapse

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
    const pad = 48
    const k = Math.min(1.1, (width - pad * 2) / box.w, (height - pad * 2) / box.h)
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

  // Drag the ground to pan. Drags that start on an image still pan once they move.
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    drag.current = { x: e.clientX, y: e.clientY, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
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
    >
      {view && (
        <div
          className={styles.world}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}
          role="list"
          aria-label="Tags"
        >
          <svg className={styles.links} aria-hidden="true">
            {cloud.edges.map((e) => {
              const t = (e.w - cloud.minW) / span
              const on = hot === null || e.a === hot || e.b === hot
              return (
                <line
                  key={`${e.a}:${e.b}`}
                  x1={cloud.nodes[e.a].x}
                  y1={cloud.nodes[e.a].y}
                  x2={cloud.nodes[e.b].x}
                  y2={cloud.nodes[e.b].y}
                  strokeWidth={1 + 7 * t}
                  strokeOpacity={hot === null ? 0.14 + 0.4 * t : on ? 0.35 + 0.5 * t : 0.04}
                />
              )
            })}
          </svg>
          {cloud.nodes.map((n, i) => (
            <div
              key={n.tag}
              role="listitem"
              className={styles.node}
              style={{ left: n.x, top: n.y, opacity: linked && !linked.has(i) ? 0.3 : 1 }}
              onPointerEnter={() => setHot(i)}
              onPointerLeave={() => setHot((h) => (h === i ? null : h))}
            >
              <Ring
                items={n.items}
                radius={n.ring}
                // Gentle: one turn in 100–160 s, neighbours turning opposite ways.
                seconds={100 + (i % 4) * 20}
                reverse={i % 2 === 1}
                hiddenId={hiddenId}
                onOpen={open}
                onStale={onStale}
                label={n.tag}
              />
              <span className={`${styles.label} glass`}>
                {n.tag}
                <span className={styles.count}>{n.count}</span>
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
  seconds,
  reverse,
  hiddenId,
  onOpen,
  onStale,
  label,
}: {
  items: ImageSummary[]
  radius: number
  seconds: number
  reverse: boolean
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
      style={
        { '--dur': `${seconds}s`, '--dir': reverse ? 'reverse' : 'normal', '--counter': reverse ? 'normal' : 'reverse' } as React.CSSProperties
      }
    >
      {items.map((item, i) => {
        const a = -Math.PI / 2 + (i / n) * 2 * Math.PI
        return (
          <button
            key={item.id}
            type="button"
            role="listitem"
            className={styles.thumb}
            data-image-id={item.id}
            aria-label={item.title || 'Untitled image'}
            // Each sits over the one before it, round the circle.
            style={{
              left: radius * Math.cos(a) - THUMB / 2,
              top: radius * Math.sin(a) - THUMB / 2,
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

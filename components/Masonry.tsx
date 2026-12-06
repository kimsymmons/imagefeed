'use client'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ImageSummary } from '@/lib/api'
import { Tile } from './Tile'
import styles from './Masonry.module.css'

const GUTTER = 32
const COL_MIN = 232
const MAX_COLS = 8

/** 04 §3: n = max(1, min(8, floor((width + 32) / (232 + 32)))). */
export function columnCount(width: number) {
  return Math.max(1, Math.min(MAX_COLS, Math.floor((width + GUTTER) / (COL_MIN + GUTTER))))
}

// Typical shapes in the library: phone, tablet, desktop, photo.
const SKELETON_RATIOS = ['9 / 19.5', '4 / 3', '3 / 4', '16 / 10', '1 / 1', '2 / 3']

const ratio = (i: ImageSummary) => (i.width && i.height ? i.height / i.width : 1)

/** Newest first, each into the currently shortest column (by summed aspect ratios). */
export function place(items: ImageSummary[], n: number): ImageSummary[][] {
  const cols: ImageSummary[][] = Array.from({ length: n }, () => [])
  const heights = new Array(n).fill(0)
  for (const it of items) {
    let k = 0
    for (let c = 1; c < n; c++) if (heights[c] < heights[k] - 1e-9) k = c
    cols[k].push(it)
    heights[k] += ratio(it)
  }
  return cols
}

export function Masonry({
  items,
  onOpen,
  onStale,
  hiddenId,
  label,
  skeleton = 0,
}: {
  items: ImageSummary[]
  onOpen: (item: ImageSummary, el: HTMLElement) => void
  onStale?: (item: ImageSummary) => void
  hiddenId?: string | null
  label: string
  /** Placeholder tiles to show at the foot of each column while a page loads. */
  skeleton?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [n, setN] = useState(0)

  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => setN(columnCount(el.clientWidth))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const cols = useMemo(() => (n ? place(items, n) : []), [items, n])

  return (
    <div ref={ref} className={styles.grid} role="list" aria-label={label}>
      {cols.map((col, c) => (
        <div key={c} className={styles.col}>
          {col.map((it) => (
            <Tile key={it.id} item={it} onOpen={onOpen} onStale={onStale} hidden={it.id === hiddenId} />
          ))}
          {Array.from({ length: skeleton }, (_, k) => (
            <div
              key={`s${k}`}
              className={styles.skeleton}
              aria-hidden="true"
              style={{ aspectRatio: SKELETON_RATIOS[(c * 3 + k) % SKELETON_RATIOS.length] }}
            />
          ))}
        </div>
      ))}
    </div>
  )
}

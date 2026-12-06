'use client'
import { memo, useState } from 'react'
import type { ImageSummary } from '@/lib/api'
import styles from './Tile.module.css'

function TileImpl({
  item,
  onOpen,
  onStale,
  hidden,
}: {
  item: ImageSummary
  onOpen: (item: ImageSummary, el: HTMLElement) => void
  onStale?: (item: ImageSummary) => void
  hidden?: boolean
}) {
  const [loaded, setLoaded] = useState(false)
  const w = item.width ?? 1
  const h = item.height ?? 1
  return (
    <div role="listitem">
      <button
        type="button"
        className={styles.tile}
        data-image-id={item.id}
        style={{ aspectRatio: `${w} / ${h}`, visibility: hidden ? 'hidden' : undefined }}
        aria-label={item.title || 'Untitled image'}
        onClick={(e) => onOpen(item, e.currentTarget)}
      >
        <span className={styles.media}>
          {item.thumb_url && (
            <img
              src={item.thumb_url}
              alt=""
              loading="lazy"
              decoding="async"
              width={w}
              height={h}
              className={loaded ? styles.loaded : undefined}
              onLoad={() => setLoaded(true)}
              onError={() => onStale?.(item)}
            />
          )}
        </span>
        <span className={styles.scrim} aria-hidden="true">
          {item.tags[0] && <span className={styles.tag}>{item.tags[0]}</span>}
        </span>
      </button>
    </div>
  )
}

export const Tile = memo(TileImpl)

'use client'
import { Icon } from './Icon'
import styles from './Rail.module.css'

/** Left rail (04 §2): feed, tag cloud, and filters. The filter panel arrives in slice 3. */
export function Rail({
  onFeed,
  feedActive,
  onTags,
  tagsActive,
}: {
  onFeed: () => void
  feedActive: boolean
  onTags: () => void
  tagsActive: boolean
}) {
  return (
    <nav className={styles.rail} aria-label="Main">
      <span className={styles.spacer} />
      <button type="button" className="icon-btn" aria-label="Feed" aria-pressed={feedActive} onClick={onFeed}>
        <Icon name="grid_view" />
      </button>
      <button type="button" className="icon-btn" aria-label="Tag cloud" aria-pressed={tagsActive} onClick={onTags}>
        <Icon name="bubble_chart" />
      </button>
      <button type="button" className="icon-btn" aria-label="Filters and sort (coming in a later slice)" disabled>
        <Icon name="tune" />
      </button>
      <span className={styles.spacer} />
    </nav>
  )
}

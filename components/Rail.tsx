'use client'
import { Icon } from './Icon'
import styles from './Rail.module.css'

/** Left rail: two icons only (04 §2). The filter panel arrives in slice 3. */
export function Rail({ onFeed, feedActive }: { onFeed: () => void; feedActive: boolean }) {
  return (
    <nav className={styles.rail} aria-label="Main">
      <span className={styles.spacer} />
      <button type="button" className="icon-btn" aria-label="Feed" aria-pressed={feedActive} onClick={onFeed}>
        <Icon name="grid_view" />
      </button>
      <button type="button" className="icon-btn" aria-label="Filters and sort (coming in a later slice)" disabled>
        <Icon name="tune" />
      </button>
      <span className={styles.spacer} />
    </nav>
  )
}

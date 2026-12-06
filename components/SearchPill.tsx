'use client'
import { forwardRef } from 'react'
import { Icon } from './Icon'
import styles from './SearchPill.module.css'

/**
 * Slice 0 shell: the floating pill with focus, width change and clear.
 * Committing a search (Enter, recents, suggestions) is slice 2 and needs n8n GET /search.
 */
export const SearchPill = forwardRef<
  HTMLInputElement,
  { value: string; focused: boolean; hidden?: boolean; onChange: (v: string) => void; onFocus: () => void; onBlur: () => void; onCommit: () => void }
>(function SearchPill({ value, focused, hidden, onChange, onFocus, onBlur, onCommit }, ref) {
  const wide = focused || value.length > 0
  return (
    <div className={styles.wrap} data-wide={wide || undefined} hidden={hidden}>
      <div className={`${styles.pill} glass`} data-focused={focused || undefined}>
        <Icon name="search" size={26} color="var(--text-2)" />
        <input
          ref={ref}
          className={styles.input}
          value={value}
          placeholder="Search your images"
          aria-label="Search your images"
          enterKeyHint="search"
          onChange={(e) => onChange(e.target.value)}
          onFocus={onFocus}
          onBlur={onBlur}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onCommit()
          }}
        />
        {value && (
          <button
            type="button"
            className={styles.clear}
            aria-label="Clear search"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => onChange('')}
          >
            <Icon name="close" size={17} />
          </button>
        )}
      </div>
    </div>
  )
})

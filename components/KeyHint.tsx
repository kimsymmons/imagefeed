'use client'
import styles from './KeyHint.module.css'

/** Flashes the handled key top left (04 §10). `n` restarts the animation. */
export function KeyHint({ label, n }: { label: string; n: number }) {
  if (!n) return null
  return (
    <div key={n} className={`${styles.hint} glass`} aria-hidden="true">
      {label}
    </div>
  )
}

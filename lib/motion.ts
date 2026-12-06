// Material 3 Expressive springs (03-motion.md §2).
// Verified 2026-12-06 against androidx ExpressiveMotionTokens.kt:
// https://github.com/androidx/androidx/blob/androidx-main/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/ExpressiveMotionTokens.kt
// Mass 1 throughout. Motion takes absolute damping, so convert from damping ratio.

type Spring = { type: 'spring'; stiffness: number; damping: number; mass: number }

function m3(ratio: number, stiffness: number): Spring {
  return { type: 'spring', stiffness, damping: ratio * 2 * Math.sqrt(stiffness), mass: 1 }
}

export const spring = {
  fastSpatial: m3(0.6, 800),
  defaultSpatial: m3(0.8, 380),
  slowSpatial: m3(0.8, 200),
  fastEffects: m3(1, 3800),
  defaultEffects: m3(1, 1600),
  slowEffects: m3(1, 800),
} as const

/**
 * Standard scheme spatial springs (damping 0.9), for the image expand and return.
 * Kim, 2026-12-06: the Expressive bounce on the image was too much.
 */
export const calm = {
  fastSpatial: m3(0.9, 1400),
  defaultSpatial: m3(0.9, 700),
  slowSpatial: m3(0.9, 300),
} as const

/** Fade for effects. Fixed durations come from the catalogue in 03 §4. */
export const fade = (ms: number, delayMs = 0) => ({
  duration: ms / 1000,
  delay: delayMs / 1000,
  ease: [0.2, 0, 0, 1] as [number, number, number, number],
})

export const withDelay = <T extends object>(t: T, ms: number) => ({ ...t, delay: ms / 1000 })

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * A spring as a CSS `linear()` easing plus duration, for CSS transitions on many
 * elements (tile hover, pill width) where a JS spring per element is wasteful.
 * Samples the damped spring step response until it settles.
 */
export function springCss(ratio: number, stiffness: number): { easing: string; ms: number } {
  const w0 = Math.sqrt(stiffness)
  const step = (t: number) => {
    if (ratio < 1) {
      const wd = w0 * Math.sqrt(1 - ratio * ratio)
      return 1 - Math.exp(-ratio * w0 * t) * (Math.cos(wd * t) + ((ratio * w0) / wd) * Math.sin(wd * t))
    }
    return 1 - Math.exp(-w0 * t) * (1 + w0 * t)
  }
  // Settle when within 0.1% and staying there.
  let end = 0.05
  while (end < 3) {
    let settled = true
    for (let t = end; t < end + 0.1; t += 0.01) if (Math.abs(1 - step(t)) > 0.001) settled = false
    if (settled) break
    end += 0.01
  }
  const n = 40
  const pts = Array.from({ length: n + 1 }, (_, i) => step((end * i) / n).toFixed(4))
  pts[n] = '1'
  return { easing: `linear(${pts.join(', ')})`, ms: Math.round(end * 1000) }
}

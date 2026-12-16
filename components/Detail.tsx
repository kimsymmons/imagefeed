'use client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { animate, motion } from 'motion/react'
import { api, type ImageDetail, type ImageSummary } from '@/lib/api'
import { calm, fade, prefersReducedMotion, spring, withDelay } from '@/lib/motion'
import { Masonry } from './Masonry'
import { Icon } from './Icon'
import styles from './Detail.module.css'

export type DetailTarget = { item: ImageSummary; from: DOMRect | null }

/** 04 §7 image width: min(440, (100vh − 172) × w/h). */
function imageWidth(item: ImageSummary, vh: number) {
  const r = item.width && item.height ? item.width / item.height : 1
  return Math.max(120, Math.min(440, (vh - 172) * r))
}

type Box = { left: number; top: number; width: number; height: number }

/**
 * Moves a copy of the image from one box to another by animating its real size,
 * not a scale, so it never stretches. The copy crops like the tile does.
 */
function fly(src: string, from: Box, to: Box, radius: [number, number], transition: object) {
  const ghost = document.createElement('div')
  ghost.setAttribute('aria-hidden', 'true')
  Object.assign(ghost.style, {
    position: 'fixed', zIndex: '12', overflow: 'hidden', pointerEvents: 'none',
    background: 'var(--tile-placeholder)', left: '0', top: '0',
  })
  const img = document.createElement('img')
  img.src = src
  Object.assign(img.style, { width: '100%', height: '100%', objectFit: 'cover', display: 'block' })
  ghost.appendChild(img)
  document.body.appendChild(ghost)
  const a = animate(
    ghost,
    {
      x: [from.left, to.left], y: [from.top, to.top],
      width: [from.width, to.width], height: [from.height, to.height],
      borderRadius: [radius[0], radius[1]],
    },
    transition,
  )
  return { finished: a.finished, remove: () => ghost.remove(), stop: () => (a.stop(), ghost.remove()) }
}

export function Detail({
  target,
  closing,
  onBack,
  onOpenRelated,
  onClosed,
  returnScope = '[data-feed]',
}: {
  target: DetailTarget
  /** Where the image flies back to on close: the feed, or the tag cloud. */
  returnScope?: string
  closing: boolean
  onBack: () => void
  onOpenRelated: (item: ImageSummary, el: HTMLElement) => void
  onClosed: () => void
}) {
  const { item, from } = target
  const layer = useRef<HTMLDivElement>(null)
  const ground = useRef<HTMLDivElement>(null)
  const chrome = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const backBtn = useRef<HTMLButtonElement>(null)
  const [vh, setVh] = useState(() => window.innerHeight)
  const [full, setFull] = useState<ImageDetail | null>(null)
  const [fullLoaded, setFullLoaded] = useState(false)
  const [related, setRelated] = useState<ImageSummary[] | null>(null)
  const reduced = prefersReducedMotion()

  useEffect(() => {
    const onResize = () => setVh(window.innerHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Detail record (original_url) and related images, per subject.
  useEffect(() => {
    const ac = new AbortController()
    setFull(null)
    setFullLoaded(false)
    setRelated(null)
    api.getImage(item.id, ac.signal).then(setFull, (e) => e.name !== 'AbortError' && console.warn('Detail failed', e))
    api.related(item, { limit: 60, signal: ac.signal }).then(setRelated, (e) => {
      if (e.name !== 'AbortError') {
        console.warn('Related failed', e)
        setRelated([])
      }
    })
    return () => ac.abort()
  }, [item])

  // Shared-element transition: the image grows from its tile to its place (03 §4).
  useLayoutEffect(() => {
    layer.current?.scrollTo({ top: 0 })
    const el = frame.current
    if (!el) return
    if (!from || reduced) {
      animate(el, { opacity: [0, 1] }, fade(200))
      return
    }
    el.style.visibility = 'hidden'
    const f = fly(item.thumb_url, from, el.getBoundingClientRect(), [4, 6], calm.slowSpatial)
    f.finished.then(() => {
      el.style.visibility = ''
      f.remove()
    })
    return () => {
      f.stop()
      el.style.visibility = ''
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id])

  useEffect(() => {
    if (!closing) backBtn.current?.focus({ preventScroll: true })
  }, [closing, item.id])

  // Back: the image returns to its tile; the rest fades (03 §4 step 6).
  useEffect(() => {
    if (!closing) return
    const el = frame.current
    const quick = fade(150)
    // Everything but the image goes at once; the feed shows through as the ground fades.
    layer.current?.querySelectorAll<HTMLElement>('[data-hide-on-close]').forEach((n) => (n.style.visibility = 'hidden'))
    const fades = [ground.current].filter(Boolean).map((n) => animate(n!, { opacity: 0 }, fade(120)))
    // The tile reappears under the pointer: no hover effect until the pointer moves.
    const root = document.documentElement
    root.dataset.settling = ''
    const unsettle = () => delete root.dataset.settling
    window.addEventListener('pointermove', unsettle, { once: true })
    // The tag cloud may show an image on several rings: prefer the one that was clicked.
    const sel = `${returnScope} [data-image-id="${CSS.escape(item.id)}"]`
    const tile = document.querySelector<HTMLElement>(`${sel}[data-origin]`) ?? document.querySelector<HTMLElement>(sel)
    const box = tile?.getBoundingClientRect()
    const visible = box && box.bottom > 0 && box.top < window.innerHeight
    let done = false
    const finish = () => {
      if (done) return
      done = true
      onClosed()
      tile?.focus({ preventScroll: true })
    }
    if (el && box && visible && !reduced) {
      const now = el.getBoundingClientRect()
      el.style.visibility = 'hidden'
      const f = fly(item.thumb_url, now, box, [6, 4], calm.defaultSpatial)
      f.finished.then(() => {
        finish()
        // Remove the copy only once the tile has painted beneath it, so nothing blinks.
        requestAnimationFrame(() => requestAnimationFrame(f.remove))
      })
    } else if (el) {
      animate(el, { opacity: 0 }, quick).then(finish)
    } else finish()
    return () => fades.forEach((f) => f.stop())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing])

  const w = imageWidth(item, vh)
  const h = item.width && item.height ? (w * item.height) / item.width : w
  const enter = (delay: number, spatial: object, ms: number) =>
    reduced ? { opacity: fade(150, 0) } : { x: withDelay(spatial, delay), y: withDelay(spatial, delay), opacity: fade(ms, delay) }

  return (
    <div ref={layer} className={styles.layer} role="dialog" aria-modal="true" aria-label={item.title || 'Untitled image'}>
      <motion.div
        ref={ground}
        className={styles.ground}
        initial={{ opacity: from ? 0 : 1 }}
        animate={{ opacity: 1 }}
        transition={fade(250)}
      />
      <div className={styles.content}>
        <div ref={chrome} className={styles.chromeLayer} data-hide-on-close>
          <motion.header
            key={`h-${item.id}`}
            className={styles.header}
            initial={reduced ? { opacity: 0 } : { y: -32, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={enter(0.12, spring.defaultSpatial, 250)}
          >
            <button ref={backBtn} type="button" className="icon-btn" aria-label="Back to feed" onClick={onBack}>
              <Icon name="arrow_back" />
            </button>
            {/* "···" menu with delete arrives in slice 5 (needs n8n DELETE /images/:id). */}
          </motion.header>
        </div>

        <div className={styles.stage}>
          <div className={styles.spacer} />
          <div ref={frame} className={styles.frame} style={{ width: w, height: h, transformOrigin: '0 0' }}>
            <img src={item.thumb_url} alt="" className={styles.img} />
            {full?.original_url && (
              <img
                src={full.original_url}
                alt={item.title || ''}
                className={styles.img}
                style={{ opacity: fullLoaded ? 1 : 0 }}
                onLoad={() => setFullLoaded(true)}
              />
            )}
          </div>
          <motion.ul
            key={`t-${item.id}`}
            className={styles.tags}
            data-hide-on-close
            aria-label="Tags"
            initial={reduced ? { opacity: 0 } : { x: 24, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={enter(0.18, spring.defaultSpatial, 250)}
          >
            {item.tags.map((t) => (
              <li key={t} className={`${styles.tag} glass`}>
                {t}
              </li>
            ))}
          </motion.ul>
        </div>

        <motion.section
          key={`r-${item.id}`}
          className={styles.related}
          data-hide-on-close
          aria-label="Related images"
          initial={reduced ? { opacity: 0 } : { y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={enter(0.2, spring.slowSpatial, 300)}
        >
          {(related === null || related.length > 0) && (
            <Masonry items={related ?? []} onOpen={onOpenRelated} label="Related images" skeleton={related === null ? 2 : 0} />
          )}
          {related && related.length === 0 && <p className={styles.none}>No other images share these tags.</p>}
        </motion.section>
      </div>
    </div>
  )
}

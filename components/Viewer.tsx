'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type ImageSummary } from '@/lib/api'
import { Masonry } from './Masonry'
import { Rail } from './Rail'
import { SearchPill } from './SearchPill'
import { KeyHint } from './KeyHint'
import { Detail, type DetailTarget } from './Detail'
import { TagCloud } from './TagCloud'
import styles from './Viewer.module.css'

const PAGE = 60
const FIVE_MIN = 5 * 60_000

function imageParam(): string | null {
  return new URLSearchParams(location.search).get('image')
}
type View = 'feed' | 'tags'
function viewParam(): View {
  return new URLSearchParams(location.search).get('view') === 'tags' ? 'tags' : 'feed'
}
function urlWith(image: string | null, view?: View) {
  const p = new URLSearchParams(location.search)
  if (image) p.set('image', image)
  else p.delete('image')
  if (view === 'tags') p.set('view', 'tags')
  else if (view === 'feed') p.delete('view')
  const s = p.toString()
  return `${location.pathname}${s ? `?${s}` : ''}`
}

export function Viewer() {
  const [items, setItems] = useState<ImageSummary[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [error, setError] = useState(false)
  const loading = useRef(false)
  const [busy, setBusy] = useState(true)
  const itemsRef = useRef(items)
  itemsRef.current = items
  const sentinel = useRef<HTMLDivElement>(null)

  const [detail, setDetail] = useState<DetailTarget | null>(null)
  const [closing, setClosing] = useState(false)

  const [query, setQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)

  // Feed or tag cloud. Kept in the URL (?view=tags) so a reload or bookmark returns to it.
  const [view, setView] = useState<View>('feed')
  useEffect(() => setView(viewParam()), [])
  const viewRef = useRef(view)
  viewRef.current = view
  const feedScroll = useRef(0)
  const switchView = useCallback((next: View) => {
    if (next === viewRef.current) return
    if (next === 'tags') feedScroll.current = window.scrollY
    history.replaceState(history.state, '', urlWith(imageParam(), next))
    setView(next)
    if (next === 'feed') requestAnimationFrame(() => window.scrollTo({ top: feedScroll.current }))
  }, [])

  const [hint, setHint] = useState({ label: '', n: 0 })
  const flash = (label: string) => setHint((h) => ({ label, n: h.n + 1 }))

  // ---- Feed paging -------------------------------------------------------
  const loadMore = useCallback(async () => {
    if (loading.current || done) return
    loading.current = true
    setBusy(true)
    setError(false)
    try {
      const page = await api.listImages({ cursor, limit: PAGE })
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.id))
        return [...prev, ...page.results.filter((r) => !seen.has(r.id))]
      })
      setCursor(page.next_cursor)
      if (!page.next_cursor) setDone(true)
    } catch (e) {
      console.warn('Feed page failed', e)
      setError(true)
    } finally {
      loading.current = false
      setBusy(false)
    }
  }, [cursor, done])

  // Fetch the next page when the end is within one viewport (04 §3).
  useEffect(() => {
    const el = sentinel.current
    if (!el || done || error) return
    const io = new IntersectionObserver((e) => e[0].isIntersecting && loadMore(), { rootMargin: '0px 0px 100% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [loadMore, done, error, items.length])

  // ---- Expired signed URLs (06 §4) --------------------------------------
  const refreshing = useRef(new Map<string, number>())
  const onStale = useCallback(async (item: ImageSummary) => {
    const last = refreshing.current.get(item.id) ?? 0
    if (Date.now() - last < 60_000) return // do not loop on a truly broken image
    const all = itemsRef.current
    const i = all.findIndex((p) => p.id === item.id)
    if (i < 0) return
    const start = Math.floor(i / PAGE) * PAGE
    const pageItems = all.slice(start, start + PAGE).filter(
      (p) => p.id === item.id || Date.parse(p.url_expires_at) - Date.now() < FIVE_MIN,
    )
    if (!pageItems.length) return
    pageItems.forEach((p) => refreshing.current.set(p.id, Date.now()))
    try {
      const fresh = await api.refresh(pageItems)
      const byId = new Map(fresh.map((f) => [f.id, f]))
      setItems((prev) => prev.map((p) => byId.get(p.id) ?? p))
    } catch (e) {
      console.warn('URL refresh failed', e)
    }
  }, [])

  // ---- Detail open / close ----------------------------------------------
  const open = useCallback((item: ImageSummary, el: HTMLElement | null, replace = false) => {
    const from = el ? el.getBoundingClientRect() : null
    setClosing(false)
    setDetail({ item, from })
    if (replace) history.replaceState({ image: item.id }, '', urlWith(item.id))
    else history.pushState({ image: item.id }, '', urlWith(item.id))
  }, [])

  const back = useCallback(() => {
    if (!detail || closing) return
    if (history.state?.image) history.back() // popstate starts the close
    else {
      history.replaceState(null, '', urlWith(null))
      setClosing(true)
    }
  }, [detail, closing])

  useEffect(() => {
    const onPop = () => {
      const id = imageParam()
      if (!id) setClosing(true)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // Deep link: ?image=<id> on load opens the detail page without a transition.
  useEffect(() => {
    const id = imageParam()
    if (!id) return
    api.getImage(id).then(
      (d) => setDetail({ item: d, from: null }),
      () => history.replaceState(null, '', urlWith(null)),
    )
  }, [])

  // Lock page scroll under the detail page; the feed keeps its position.
  useEffect(() => {
    document.documentElement.style.overflow = detail ? 'hidden' : ''
  }, [detail])

  // ---- Keyboard (05 §5) ---------------------------------------------------
  const backRef = useRef(back)
  backRef.current = back
  const detailRef = useRef(detail)
  detailRef.current = detail
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
      if (e.key === 'Escape') {
        if (typing && t === searchRef.current) {
          searchRef.current?.blur()
          flash('Esc')
          return
        }
        if (detailRef.current) {
          backRef.current()
          flash('Esc')
        }
        return
      }
      const plain = !typing && !e.metaKey && !e.ctrlKey && !e.altKey
      if ((e.key === 't' || e.key === 'T') && plain && !detailRef.current) {
        e.preventDefault()
        switchView(viewRef.current === 'tags' ? 'feed' : 'tags')
        flash('T')
        return
      }
      if ((e.key === 's' || e.key === 'S') && plain) {
        e.preventDefault()
        if (detailRef.current) backRef.current()
        const fromTags = viewRef.current === 'tags'
        switchView('feed')
        const focus = () => {
          const input = searchRef.current
          if (!input) return
          input.focus()
          const end = input.value.length
          input.setSelectionRange(end, end)
        }
        // From the tag cloud the pill is still hidden this frame; focus once it shows.
        if (fromTags) requestAnimationFrame(focus)
        else focus()
        flash('S')
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [switchView])

  const goFeed = () => {
    setQuery('')
    if (view === 'tags') {
      feedScroll.current = 0
      switchView('feed')
    } else window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <>
      <KeyHint label={hint.label} n={hint.n} />
      <div className={styles.shell} inert={detail && !closing ? true : undefined} aria-hidden={detail && !closing ? true : undefined}>
        <Rail
          onFeed={goFeed}
          feedActive={false}
          onTags={() => switchView(view === 'tags' ? 'feed' : 'tags')}
          tagsActive={view === 'tags'}
        />
        {view === 'tags' && <TagCloud onOpen={(it, el) => open(it, el)} hiddenId={detail?.item.id} paused={!!detail} />}
        <main className={styles.main} data-feed hidden={view === 'tags'}>
          {(items.length > 0 || (busy && !error)) && (
            <Masonry
              items={items}
              onOpen={(it, el) => open(it, el)}
              onStale={onStale}
              hiddenId={detail?.item.id}
              label="Images"
              skeleton={busy && !error ? (items.length ? 1 : 3) : 0}
            />
          )}
          {done && items.length === 0 && <p className={styles.note}>No images yet.</p>}
          {error && (
            <p className={styles.note}>
              Couldn&rsquo;t load images.{' '}
              <button type="button" className={styles.retry} onClick={loadMore}>
                Try again
              </button>
            </p>
          )}
          <div ref={sentinel} aria-hidden="true" />
        </main>
        {/* Dismissal rule (05 §1): while search is focused a click elsewhere only closes it. */}
        {searchFocused && (
          <div
            className={styles.catcher}
            onPointerDown={(e) => {
              e.preventDefault()
              searchRef.current?.blur()
            }}
          />
        )}
        <SearchPill
          ref={searchRef}
          hidden={!!detail || view === 'tags'}
          value={query}
          focused={searchFocused}
          onChange={setQuery}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          onCommit={() => {
            /* Search runs in slice 2, once n8n GET /search exists. */
          }}
        />
      </div>
      {detail && (
        <Detail
          key="detail"
          target={detail}
          closing={closing}
          onBack={back}
          onOpenRelated={(it, el) => open(it, el, true)}
          returnScope={view === 'tags' ? '[data-cloud]' : '[data-feed]'}
          onClosed={() => {
            setDetail(null)
            setClosing(false)
          }}
        />
      )}
    </>
  )
}

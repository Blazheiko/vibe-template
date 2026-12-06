// feat-350 (Р4): the page scrolls in the window, and the router's `scrollBehavior` is a thin
// adapter to this module (the API is deprecated in vue-router 5.4; the guarantees are tested here,
// not the API). The router remembers the position of each history entry and hands it over on Back
// and Forward only; this module decides where a navigation lands and waits for it:
//
// - a page that loads its data after it mounts is not tall enough at first: the position is
//   tried again each time the content changes, for at most SCROLL_RESTORE_WAIT_MS, then the
//   furthest the page can scroll is taken (feat-306: no polling);
// - a fragment whose element is not there yet is waited for the same way, then the top;
// - while it waits, nothing scrolls (no partial tries): the router scrolls once, with the result;
// - a newer navigation (`cancel()` in the first global beforeEach) or the user scrolling (wheel,
//   touch, a scroll key, the scrollbar) ends the wait with `false`. A `scroll` event does not:
//   scroll anchoring, focus and a page's own scrollIntoView move the window too;
// - once landed on, a fragment's element is held there while the content above it settles (its
//   data comes and it grows): from the frame after the router's scroll, for at most the same limit
//   counted from the landing, each content change (and the frame after it) puts the element back
//   at its offset with an instant scroll. Firefox's scroll anchoring does not always compensate a
//   change that comes in the frame of the landing (feature-state/feat-350, 2026-12-06). The hold
//   ends like a wait (a newer navigation, the user scrolling), at the limit, or when the element
//   is removed. A script that scrolls the window meanwhile is undone on the next content change:
//   the user's scrolling is told by its input. Back and Forward are not held: they wait for the
//   height instead.
//
// Ported from the former scroll module of the page container (feat-293, feat-306) without its
// position map and Back/Forward tracker: the router passes `savedPosition` for a popstate only, and
// not to a Back that a guard redirected.

import { START_LOCATION, type RouteLocationNormalized } from 'vue-router'

import { findHashTarget } from '@/utils/scroll-to-hash'

export const SCROLL_RESTORE_WAIT_MS = 3000

/** Where the router scrolls the window to; `false`: it does not scroll. */
export type ScrollTarget = { left?: number; top: number } | false

type Route = Pick<RouteLocationNormalized, 'path' | 'hash' | 'meta'>

export interface ScrollWindow {
    readonly scrollY: number
    readonly innerHeight: number
    getComputedStyle: (element: Element) => { scrollMarginTop: string; scrollPaddingTop: string }
    /** The hold of a fragment target scrolls with it (instant), after the router's own scroll. */
    scrollTo: (options: ScrollToOptions) => void
    requestAnimationFrame: (callback: FrameRequestCallback) => number
    cancelAnimationFrame: (handle: number) => void
}

export interface ScrollDocument extends Pick<
    Document,
    'getElementById' | 'addEventListener' | 'removeEventListener'
> {
    readonly documentElement: Element &
        Pick<HTMLElement, 'clientWidth' | 'clientHeight' | 'scrollHeight'>
}

export interface ScrollRestoreOptions {
    win: ScrollWindow
    doc: ScrollDocument
    /** Calls back when the content may have changed; returns the stop function. */
    watchContent: (callback: () => void) => () => void
    /**
     * How far the window can scroll now. Default: `scrollHeight - innerHeight` of the document,
     * not of `#app`: with `min-height: 100dvh` its height grows with its content, so its own range
     * stays 0.
     */
    scrollRange?: () => number
    waitMs?: number
}

export interface ScrollRestore {
    /** The router's `scrollBehavior`: a position, `false`, or a promise of one while it waits. */
    behavior: (
        to: Route,
        from: Route,
        savedPosition: { left: number; top: number } | null,
    ) => ScrollTarget | Promise<ScrollTarget>
    /**
     * A newer navigation: a position or a fragment still waited for is no longer brought, and a
     * fragment target is no longer held.
     */
    cancel: () => void
    /** Cancels on the user scrolling (see `listenUserIntent` below); returns the stop function. */
    listenUserIntent: () => () => void
}

export function createScrollRestore(options: ScrollRestoreOptions): ScrollRestore {
    const { win, doc, watchContent } = options
    const waitMs = options.waitMs ?? SCROLL_RESTORE_WAIT_MS
    const scrollRange =
        options.scrollRange ?? (() => doc.documentElement.scrollHeight - win.innerHeight)

    // The wait in progress, if any: ending it settles its promise. This replaces the generation
    // counter of the former container module: a newer navigation ends the older wait instead of
    // outliving it.
    let pending: ((result: ScrollTarget) => void) | null = null
    // The hold of a fragment target in progress, if any: calling it ends the hold.
    let releaseHold: (() => void) | null = null
    const cancel = (): void => {
        pending?.(false)
        releaseHold?.()
    }

    /** `ready()` now, or once the content changes so that it is not null, or `late()` at the limit. */
    const wait = (
        ready: () => ScrollTarget | null,
        late: () => ScrollTarget,
    ): ScrollTarget | Promise<ScrollTarget> => {
        const now = ready()
        if (now !== null) return now
        return new Promise((resolve) => {
            const end = (result: ScrollTarget): void => {
                unwatch()
                clearTimeout(timer)
                pending = null
                resolve(result)
            }
            const unwatch = watchContent(() => {
                const result = ready()
                if (result !== null) end(result)
            })
            const timer = setTimeout(() => {
                end(late())
            }, waitMs)
            pending = end
        })
    }

    // Р5: the offset of a fragment's element from the top of the window once landed on: what its
    // scrollIntoView uses too, the document's scroll-padding-top (the sticky header) plus the
    // element's scroll-margin-top.
    const offsetOf = (element: Element): number => {
        const px = (value: string): number => {
            const parsed = Number.parseFloat(value)
            return Number.isFinite(parsed) ? parsed : 0
        }
        const margin = px(win.getComputedStyle(element).scrollMarginTop)
        const padding = px(win.getComputedStyle(doc.documentElement).scrollPaddingTop)
        return padding + margin
    }

    /**
     * Keeps `element` at its offset after the router has scrolled to it (see the top of the file).
     * The first check is on the next frame: the router scrolls in a microtask after `behavior`
     * returns or its promise settles. Whatever moved the element (content above it, or Firefox
     * moving the window back by a growth the hold had already put right, measured 2026-12-06), it
     * is put back; the user's own scrolling ends the hold instead (`cancel`).
     */
    const hold = (element: Element): void => {
        let frame: number | null = null
        let unwatch: (() => void) | null = null
        const release = (): void => {
            unwatch?.()
            unwatch = null
            if (frame !== null) win.cancelAnimationFrame(frame)
            frame = null
            clearTimeout(timer)
            if (releaseHold === release) releaseHold = null
        }
        const check = (): void => {
            if (!element.isConnected) {
                release()
                return
            }
            const drift = element.getBoundingClientRect().top - offsetOf(element)
            // As far as the page can scroll now: a target below that is not chased.
            const top = Math.max(0, Math.min(win.scrollY + drift, scrollRange()))
            // 1 px: positions can be fractional.
            if (Math.abs(top - win.scrollY) > 1) win.scrollTo({ top, behavior: 'instant' })
        }
        /** Checks on the next frame (once per frame): scroll anchoring acts after a layout. */
        const onNextFrame = (): void => {
            frame ??= win.requestAnimationFrame(() => {
                frame = null
                // The first frame after the landing starts the watch.
                unwatch ??= watchContent(() => {
                    check()
                    if (releaseHold === release) onNextFrame()
                })
                check()
            })
        }
        const timer = setTimeout(release, waitMs)
        releaseHold = release
        onNextFrame()
    }

    // Р5: the router decoded the fragment once; the id is looked up as is.
    const fragment = (id: string): { top: number; element: Element } | null => {
        const element = findHashTarget(id, doc)
        if (element === null) return null
        const top = element.getBoundingClientRect().top + win.scrollY
        return { top: top - offsetOf(element), element }
    }

    return {
        behavior(to, from, savedPosition) {
            cancel()
            // Р4, in this order. 1: the page scrolls itself (Р3).
            if (to.meta.ownScroll === true) return false
            // 2: Back and Forward, also between entries that differ only in the query.
            if (savedPosition !== null) {
                const { left, top } = savedPosition
                // 1 px: a saved position can be fractional, the range is whole pixels.
                return wait(
                    () => (scrollRange() + 1 >= top ? { left, top } : null),
                    () => ({ left, top: Math.max(0, Math.min(top, scrollRange())) }),
                )
            }
            // 3: only the query changed (sorting, a filter, pagination): the window stays. The
            // first navigation comes from START_LOCATION, whose path is `/` too.
            if (from !== START_LOCATION && to.path === from.path && to.hash === from.hash) {
                return false
            }
            // 4: a fragment, on a new path or a new fragment.
            if (to.hash !== '') {
                const id = to.hash.slice(1)
                const landed = (): ScrollTarget | null => {
                    const found = fragment(id)
                    if (found === null) return null
                    hold(found.element)
                    return { top: found.top }
                }
                return wait(landed, () => ({ top: 0 }))
            }
            // 5: a new page starts at the top.
            return { top: 0 }
        },
        cancel,
        listenUserIntent: () => listenUserIntent(doc, cancel),
    }
}

/** Keys that scroll the page; in a text field they move the caret instead. */
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])

const isEditable = (target: EventTarget | null): boolean =>
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest('input, textarea, select') !== null)

/**
 * Calls `onUser` when the user starts scrolling the window: a wheel or a touch, a scroll key
 * outside a text field, Tab (anywhere: the browser scrolls the newly focused element into view,
 * and scrolling back would leave the focus off screen), or a pointerdown on the window scrollbar,
 * which lies outside the client area of the root element (feat-306; whether an engine delivers it
 * is recorded in progress.md). Returns the function that stops listening.
 */
function listenUserIntent(doc: ScrollDocument, onUser: () => void): () => void {
    const scrollbar = (event: Event): void => {
        if (!(event instanceof MouseEvent)) return
        const root = doc.documentElement
        if (event.clientX >= root.clientWidth || event.clientY >= root.clientHeight) onUser()
    }
    const key = (event: Event): void => {
        if (!(event instanceof KeyboardEvent)) return
        if (event.key === 'Tab') onUser()
        else if (SCROLL_KEYS.has(event.key) && !isEditable(event.target)) onUser()
    }
    const passive = { capture: true, passive: true }
    doc.addEventListener('wheel', onUser, passive)
    doc.addEventListener('touchstart', onUser, passive)
    doc.addEventListener('pointerdown', scrollbar, passive)
    doc.addEventListener('keydown', key, { capture: true })
    return () => {
        doc.removeEventListener('wheel', onUser, passive)
        doc.removeEventListener('touchstart', onUser, passive)
        doc.removeEventListener('pointerdown', scrollbar, passive)
        doc.removeEventListener('keydown', key, { capture: true })
    }
}

/**
 * feat-306, on the window (Р4): calls back when the content of `#app` may have changed what the
 * window can scroll. The page in it may be a `v-if` (a comment at first), may be swapped for
 * another root, or may keep a fixed height while its content overflows it, so the watch is on the
 * whole subtree (a MutationObserver) and on the size of `#app` and of whichever roots are in it now
 * (a ResizeObserver, re-attached on each change: an image or a font changes a size without a DOM
 * change). The caller compares the document scroll range itself, and a fragment's element can
 * appear without changing it. Returns the function that stops watching.
 */
export function watchContentOf(app: HTMLElement, callback: () => void): () => void {
    const resizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(callback)
    const observeRoots = (): void => {
        if (resizes === null) return
        resizes.disconnect()
        resizes.observe(app)
        for (const child of app.children) resizes.observe(child)
    }
    const mutations = new MutationObserver(() => {
        observeRoots()
        callback()
    })
    mutations.observe(app, { childList: true, subtree: true, characterData: true })
    observeRoots()
    return () => {
        mutations.disconnect()
        resizes?.disconnect()
    }
}

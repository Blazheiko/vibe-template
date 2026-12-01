// feat-293 (Р1): the page scrolls in `.app-main`, not in the window, so the router's own
// scrollBehavior cannot keep the position. A new page starts at the top (or at its fragment);
// Back and Forward bring back the position of that history entry. A page that loads its data
// after it mounts is not tall enough at first: the position is tried again each time the content
// changes size until it fits, for at most MAIN_SCROLL_RESTORE_WAIT_MS (feat-306: no polling, so a
// page that got shorter costs nothing while it waits); a newer navigation or the user scrolling
// stops the wait, and the same holds for the wait for a fragment.

import { isNavigationFailure, NavigationFailureType } from 'vue-router'
import type { ScrollToHashOptions } from './scroll-to-hash'

export const MAIN_SCROLL_RESTORE_WAIT_MS = 3000

interface ScrollBox {
    scrollTop: number
}

export interface MainScrollOptions {
    /** The scroll container; null while the app is still loading. */
    container: () => ScrollBox | null
    /** The key of the current history entry (vue-router's `history.state.position`). */
    key: () => number | null
    scrollToHash: (hash: string, options: Pick<ScrollToHashOptions, 'cancelled'>) => unknown
    /** Calls back when the content of the container changes size; returns the stop function. */
    watchContent: (callback: () => void) => () => void
}

export interface MainScroll {
    /** Before a navigation: remember where the entry being left is scrolled to. */
    leave: () => void
    /** After it: `restore` for Back/Forward (and a reload), `hash` of the address arrived at. */
    arrive: (to: { restore: boolean; hash: string }) => void
    /** The user scrolls: a position or a fragment still waited for is no longer brought. */
    interrupt: () => void
}

export function createMainScroll(options: MainScrollOptions): MainScroll {
    const positions = new Map<number, number>()
    // The entry shown now. On Back, history.state is the target's already when guards run.
    let current: number | null = null
    let generation = 0
    // The wait for a position: stops watching the content and the time limit.
    let stopWaiting: (() => void) | null = null
    const endWait = (): void => {
        stopWaiting?.()
        stopWaiting = null
    }

    const restore = (box: ScrollBox, top: number): void => {
        const attempt = (): boolean => {
            box.scrollTop = top
            return Math.abs(box.scrollTop - top) <= 1
        }
        if (attempt()) return
        const unwatch = options.watchContent(() => {
            if (attempt()) endWait()
        })
        const timer = setTimeout(endWait, MAIN_SCROLL_RESTORE_WAIT_MS)
        stopWaiting = () => {
            unwatch()
            clearTimeout(timer)
        }
    }

    return {
        leave() {
            const box = options.container()
            if (box !== null && current !== null) positions.set(current, box.scrollTop)
        },
        arrive({ restore: back, hash }) {
            generation += 1
            endWait()
            current = options.key()
            const box = options.container()
            const saved = back && current !== null ? positions.get(current) : undefined
            if (saved !== undefined && box !== null) {
                restore(box, saved)
                return
            }
            if (box !== null) box.scrollTop = 0
            const mine = generation
            if (hash !== '') {
                void options.scrollToHash(hash, { cancelled: () => mine !== generation })
            }
        },
        interrupt() {
            generation += 1
            endWait()
        },
    }
}

/**
 * feat-306: calls back when the container `main` can scroll further or less far than before. The
 * page in it may be a `v-if` (a comment at first), may be swapped for another root, or may keep a
 * fixed height while its content overflows it, so the watch is on the whole subtree (a
 * MutationObserver) and on the size of whichever element roots are there now (a ResizeObserver,
 * re-attached on each change: an image or a font changes a size without a DOM change). What is
 * compared is the scroll range itself. Returns the function that stops watching.
 */
export function watchContentOf(main: HTMLElement, callback: () => void): () => void {
    const range = (): number => main.scrollHeight - main.clientHeight
    let last = range()
    const check = (): void => {
        const now = range()
        if (now === last) return
        last = now
        callback()
    }
    const resizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check)
    const observeRoots = (): void => {
        if (resizes === null) return
        resizes.disconnect()
        for (const child of main.children) resizes.observe(child)
    }
    const mutations = new MutationObserver(() => {
        observeRoots()
        check()
    })
    mutations.observe(main, { childList: true, subtree: true, characterData: true })
    observeRoots()
    return () => {
        mutations.disconnect()
        resizes?.disconnect()
    }
}

/**
 * Back and Forward: the history calls its listeners on popstate only (not on push or replace).
 * The returned function, called in `afterEach` for every navigation, tells whether the one that
 * completed is that Back/Forward itself. A guard that redirects it starts another navigation
 * (`redirectedFrom` set, another address): that page opens at the top. Either way the popstate is
 * forgotten, except by a navigation it cancelled.
 */
export function backForwardTracker(
    history: { listen: (callback: (to: string) => void) => unknown },
    resolve: (to: string) => { fullPath: string },
): (to: { fullPath: string; redirectedFrom?: unknown }, failure?: unknown) => boolean {
    let popped: string | null = null
    history.listen((to) => {
        popped = resolve(to).fullPath
    })
    return (to, failure) => {
        // feat-306: a Back while a push is still in its guards cancels that push, and the router
        // reports the cancelled push to afterEach after the popstate: the Back is still pending.
        if (isNavigationFailure(failure, NavigationFailureType.cancelled)) return false
        const hit = popped !== null && to.redirectedFrom === undefined && to.fullPath === popped
        popped = null
        return hit
    }
}

/** Keys that scroll the page; in a text field they move the caret instead. */
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])

const isEditable = (target: EventTarget | null): boolean =>
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest('input, textarea, select') !== null)

/**
 * Calls `onUser` when the user starts scrolling the container: a wheel or a touch inside it, a
 * pointerdown on its scrollbar (feat-306), or a scroll key outside a text field. Returns the function that stops listening.
 */
export function listenUserScroll(
    target: Pick<Document, 'addEventListener' | 'removeEventListener'>,
    container: () => Element | null,
    onUser: () => void,
): () => void {
    const pointer = (event: Event): void => {
        const box = container()
        if (box !== null && event.target instanceof Node && box.contains(event.target)) onUser()
    }
    // A press on the content is a click; on the container itself, it grabs the scrollbar only
    // outside the client area (feat-306: the padding and an empty area are inside it).
    const scrollbar = (event: Event): void => {
        const box = container()
        if (box === null || event.target !== box || !(event instanceof MouseEvent)) return
        const rect = box.getBoundingClientRect()
        const left = rect.left + box.clientLeft
        const top = rect.top + box.clientTop
        const x = event.clientX
        const y = event.clientY
        if (x < left || x >= left + box.clientWidth || y < top || y >= top + box.clientHeight) {
            onUser()
        }
    }
    const key = (event: KeyboardEvent): void => {
        if (SCROLL_KEYS.has(event.key) && !isEditable(event.target)) onUser()
    }
    const passive = { capture: true, passive: true }
    target.addEventListener('wheel', pointer, passive)
    target.addEventListener('touchstart', pointer, passive)
    target.addEventListener('pointerdown', scrollbar, passive)
    target.addEventListener('keydown', key, { capture: true })
    return () => {
        target.removeEventListener('wheel', pointer, passive)
        target.removeEventListener('touchstart', pointer, passive)
        target.removeEventListener('pointerdown', scrollbar, passive)
        target.removeEventListener('keydown', key, { capture: true })
    }
}

// feat-293 (Р1): the page scrolls in `.app-main`, not in the window, so the router's own
// scrollBehavior cannot keep the position. A new page starts at the top (or at its fragment);
// Back and Forward bring back the position of that history entry. A page that loads its data
// after it mounts is not tall enough at first: the position is tried again until it fits, for at
// most MAIN_SCROLL_RESTORE_WAIT_MS, and a newer navigation stops the wait.

export const MAIN_SCROLL_RESTORE_WAIT_MS = 3000
const POLL_MS = 50

interface ScrollBox {
    scrollTop: number
}

export interface MainScrollOptions {
    /** The scroll container; null while the app is still loading. */
    container: () => ScrollBox | null
    /** The key of the current history entry (vue-router's `history.state.position`). */
    key: () => number | null
    scrollToHash: (hash: string) => unknown
}

export interface MainScroll {
    /** Before a navigation: remember where the entry being left is scrolled to. */
    leave: () => void
    /** After it: `restore` for Back/Forward (and a reload), `hash` of the address arrived at. */
    arrive: (to: { restore: boolean; hash: string }) => void
}

export function createMainScroll(options: MainScrollOptions): MainScroll {
    const positions = new Map<number, number>()
    // The entry shown now. On Back, history.state is the target's already when guards run.
    let current: number | null = null
    let generation = 0

    const restore = (box: ScrollBox, top: number, mine: number): void => {
        const started = Date.now()
        const attempt = (): void => {
            if (mine !== generation) return
            box.scrollTop = top
            if (Math.abs(box.scrollTop - top) <= 1) return
            if (Date.now() - started >= MAIN_SCROLL_RESTORE_WAIT_MS) return
            setTimeout(attempt, POLL_MS)
        }
        attempt()
    }

    return {
        leave() {
            const box = options.container()
            if (box !== null && current !== null) positions.set(current, box.scrollTop)
        },
        arrive({ restore: back, hash }) {
            generation += 1
            current = options.key()
            const box = options.container()
            const saved = back && current !== null ? positions.get(current) : undefined
            if (saved !== undefined && box !== null) {
                restore(box, saved, generation)
                return
            }
            if (box !== null) box.scrollTop = 0
            if (hash !== '') void options.scrollToHash(hash)
        },
    }
}

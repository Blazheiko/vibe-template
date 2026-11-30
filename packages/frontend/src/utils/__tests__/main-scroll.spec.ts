import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createMainScroll, MAIN_SCROLL_RESTORE_WAIT_MS } from '../main-scroll'

// feat-293 (Р1): `.app-main` scrolls, not the window, so the router's scrollBehavior cannot keep
// the position. A new page starts at the top; Back and Forward bring the position of that history
// entry back, once the page has grown tall enough for it.

/** A scroll container: scrollTop is clamped to what the content allows, as a browser does. */
const container = (contentHeight: number, viewport = 500) => {
    let top = 0
    const box = {
        contentHeight,
        get scrollTop() {
            return top
        },
        set scrollTop(value: number) {
            top = Math.max(0, Math.min(value, box.contentHeight - viewport))
        },
    }
    return box
}

let key: number | null = 1
let box = container(3000)
const scrollToHash = vi.fn(() => Promise.resolve(true))
const make = () => createMainScroll({ container: () => box, key: () => key, scrollToHash })

beforeEach(() => {
    vi.useFakeTimers()
    key = 1
    box = container(3000)
})
afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
})

describe('main scroll', () => {
    it('a new page starts at the top', () => {
        const scroll = make()
        scroll.arrive({ restore: false, hash: '' })
        box.scrollTop = 900
        scroll.leave()
        key = 2
        scroll.arrive({ restore: false, hash: '' })
        expect(box.scrollTop).toBe(0)
    })

    it('Back brings the position of that entry back', async () => {
        const scroll = make()
        scroll.arrive({ restore: false, hash: '' })
        box.scrollTop = 900
        scroll.leave()
        key = 2
        scroll.arrive({ restore: false, hash: '' })
        box.scrollTop = 40
        scroll.leave()

        key = 1
        scroll.arrive({ restore: true, hash: '' })
        await vi.advanceTimersByTimeAsync(0)
        expect(box.scrollTop).toBe(900)
    })

    it('waits for a page that loads its data before the position fits', async () => {
        const scroll = make()
        scroll.arrive({ restore: false, hash: '' })
        box.scrollTop = 1800
        scroll.leave()
        key = 2
        scroll.arrive({ restore: false, hash: '' })
        scroll.leave()

        key = 1
        box = container(600)
        scroll.arrive({ restore: true, hash: '' })
        await vi.advanceTimersByTimeAsync(200)
        expect(box.scrollTop).toBe(100)

        box.contentHeight = 3000
        await vi.advanceTimersByTimeAsync(100)
        expect(box.scrollTop).toBe(1800)
    })

    it('stops waiting after the limit, and when another navigation comes', async () => {
        const scroll = make()
        scroll.arrive({ restore: false, hash: '' })
        box.scrollTop = 1800
        scroll.leave()
        key = 2
        scroll.arrive({ restore: false, hash: '' })
        scroll.leave()

        key = 1
        box = container(600)
        scroll.arrive({ restore: true, hash: '' })
        await vi.advanceTimersByTimeAsync(MAIN_SCROLL_RESTORE_WAIT_MS + 100)
        box.contentHeight = 3000
        await vi.advanceTimersByTimeAsync(200)
        expect(box.scrollTop).toBe(100)

        // A newer navigation cancels the wait of the older one.
        box = container(600)
        scroll.arrive({ restore: true, hash: '' })
        key = 3
        scroll.arrive({ restore: false, hash: '' })
        box.contentHeight = 3000
        await vi.advanceTimersByTimeAsync(200)
        expect(box.scrollTop).toBe(0)
    })

    it('an entry with no saved position (a reload) starts at the top and goes to the fragment', () => {
        const scroll = make()
        box.scrollTop = 700
        scroll.arrive({ restore: true, hash: '#sessions' })
        expect(box.scrollTop).toBe(0)
        expect(scrollToHash).toHaveBeenCalledWith('#sessions')
    })

    it('a restored position wins over the fragment', async () => {
        const scroll = make()
        scroll.arrive({ restore: false, hash: '#sessions' })
        box.scrollTop = 1200
        scroll.leave()
        key = 2
        scroll.arrive({ restore: false, hash: '' })
        scrollToHash.mockClear()

        key = 1
        scroll.arrive({ restore: true, hash: '#sessions' })
        await vi.advanceTimersByTimeAsync(0)
        expect(box.scrollTop).toBe(1200)
        expect(scrollToHash).not.toHaveBeenCalled()
    })

    it('no container yet (the app is still loading): nothing breaks', () => {
        const scroll = createMainScroll({ container: () => null, key: () => 1, scrollToHash })
        scroll.leave()
        scroll.arrive({ restore: false, hash: '#sessions' })
        expect(scrollToHash).toHaveBeenCalledWith('#sessions')
    })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createMemoryHistory, createRouter } from 'vue-router'

import {
    backForwardTracker,
    createMainScroll,
    listenUserScroll,
    MAIN_SCROLL_RESTORE_WAIT_MS,
} from '../main-scroll'
import { scrollToHash as realScrollToHash } from '../scroll-to-hash'

// feat-293 (Р1): `.app-main` scrolls, not the window, so the router's scrollBehavior cannot keep
// the position. A new page starts at the top; Back and Forward bring the position of that history
// entry back, once the page has grown tall enough for it.

/** Who watches the content of the container for a change of its size (a ResizeObserver). */
const watchers = new Set<() => void>()
const watchContent = (callback: () => void): (() => void) => {
    watchers.add(callback)
    return () => {
        watchers.delete(callback)
    }
}

/**
 * A scroll container: scrollTop is clamped to what the content allows, as a browser does; a new
 * content height is reported to the watchers. `writes` counts the writes of scrollTop.
 */
const container = (contentHeight: number, viewport = 500) => {
    let top = 0
    let height = contentHeight
    const box = {
        writes: 0,
        get contentHeight() {
            return height
        },
        set contentHeight(value: number) {
            height = value
            for (const watcher of [...watchers]) watcher()
        },
        get scrollTop() {
            return top
        },
        set scrollTop(value: number) {
            box.writes += 1
            top = Math.max(0, Math.min(value, height - viewport))
        },
    }
    return box
}

let key: number | null = 1
let box = container(3000)
const scrollToHash = vi.fn(() => Promise.resolve(true))
const make = () =>
    createMainScroll({ container: () => box, key: () => key, scrollToHash, watchContent })

beforeEach(() => {
    vi.useFakeTimers()
    key = 1
    box = container(3000)
})
afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    watchers.clear()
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
        expect(scrollToHash).toHaveBeenCalledWith('#sessions', expect.anything())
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
        const scroll = createMainScroll({
            container: () => null,
            key: () => 1,
            scrollToHash,
            watchContent,
        })
        scroll.leave()
        scroll.arrive({ restore: false, hash: '#sessions' })
        expect(scrollToHash).toHaveBeenCalledWith('#sessions', expect.anything())
    })

    // Review fix: the user scrolling during the wait takes over; the restore stops.
    it('the user scrolling stops the wait for the position', async () => {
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
        await vi.advanceTimersByTimeAsync(100)
        scroll.interrupt()
        box.scrollTop = 20
        box.contentHeight = 3000
        await vi.advanceTimersByTimeAsync(200)
        expect(box.scrollTop).toBe(20)
    })

    // feat-306: a page that got shorter than the position is not polled for the whole wait: the
    // position is tried again only when the content changes size, and the watch ends with the wait.
    it('waits for the content to grow without polling, and stops watching at the limit', async () => {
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
        expect(box.writes).toBe(1)
        expect(watchers.size).toBe(0)
        expect(vi.getTimerCount()).toBe(0)
    })

    it('a position reached stops watching the content', async () => {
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
        expect(watchers.size).toBe(1)
        box.contentHeight = 3000
        expect(box.scrollTop).toBe(1800)
        expect(watchers.size).toBe(0)
        expect(vi.getTimerCount()).toBe(0)
    })

    // Review fix: the wait for a fragment is cancelled like the wait for a position.
    it('a newer navigation or the user scrolling cancels the wait for a fragment', async () => {
        const scrollIntoView = vi.fn()
        let section: { scrollIntoView: () => void } | null = null
        const root = { querySelector: () => section } as unknown as Pick<Document, 'querySelector'>
        const scroll = createMainScroll({
            container: () => box,
            key: () => key,
            scrollToHash: (hash, options) => realScrollToHash(hash, { ...options, root }),
            watchContent,
        })

        scroll.arrive({ restore: false, hash: '#sessions' })
        key = 2
        scroll.arrive({ restore: false, hash: '' })
        section = { scrollIntoView }
        await vi.advanceTimersByTimeAsync(200)
        expect(scrollIntoView).not.toHaveBeenCalled()

        section = null
        scroll.arrive({ restore: false, hash: '#sessions' })
        scroll.interrupt()
        section = { scrollIntoView }
        await vi.advanceTimersByTimeAsync(200)
        expect(scrollIntoView).not.toHaveBeenCalled()

        scroll.arrive({ restore: false, hash: '#sessions' })
        expect(scrollIntoView).toHaveBeenCalledOnce()
    })
})

describe('listenUserScroll', () => {
    const setup = () => {
        document.body.innerHTML =
            '<div class="app-main"><p id="inside">x</p><input id="field"></div><p id="outside">y</p>'
        const onUser = vi.fn()
        const stop = listenUserScroll(document, () => document.querySelector('.app-main'), onUser)
        return { onUser, stop }
    }
    const at = (id: string): HTMLElement => {
        const element = document.getElementById(id)
        if (element === null) throw new Error(`no #${id}`)
        return element
    }

    it('a wheel or a touch inside the scroll container is the user scrolling', () => {
        const { onUser, stop } = setup()
        at('inside').dispatchEvent(new Event('wheel', { bubbles: true }))
        at('inside').dispatchEvent(new Event('touchstart', { bubbles: true }))
        expect(onUser).toHaveBeenCalledTimes(2)
        at('outside').dispatchEvent(new Event('wheel', { bubbles: true }))
        expect(onUser).toHaveBeenCalledTimes(2)
        stop()
        at('inside').dispatchEvent(new Event('wheel', { bubbles: true }))
        expect(onUser).toHaveBeenCalledTimes(2)
    })

    // feat-306: dragging the scrollbar starts with a pointerdown on the container itself.
    it('a pointerdown on the scrollbar is the user scrolling, one on the content is not', () => {
        const { onUser, stop } = setup()
        const main = document.querySelector('.app-main')
        main?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
        expect(onUser).toHaveBeenCalledTimes(1)
        at('inside').dispatchEvent(new Event('pointerdown', { bubbles: true }))
        expect(onUser).toHaveBeenCalledTimes(1)
        stop()
        main?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
        expect(onUser).toHaveBeenCalledTimes(1)
    })

    it('a scroll key is the user scrolling, other keys and keys in a field are not', () => {
        const { onUser, stop } = setup()
        for (const key of ['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' ']) {
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
        }
        expect(onUser).toHaveBeenCalledTimes(7)
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
        at('field').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
        expect(onUser).toHaveBeenCalledTimes(7)
        stop()
    })
})

// Review fix: a Back/Forward that a guard redirects opens the page it lands on at the top.
describe('backForwardTracker', () => {
    const setup = async () => {
        const history = createMemoryHistory()
        const view = { render: () => null }
        const router = createRouter({
            history,
            routes: ['/a', '/b', '/c', '/login'].map((path) => ({ path, component: view })),
        })
        let blockC = false
        let holdC: Promise<void> | null = null
        router.beforeEach(async (to) => {
            if (to.path === '/c' && holdC !== null) await holdC
            return blockC && to.path === '/c' ? '/login' : true
        })
        const isBackForward = backForwardTracker(history, (to) => router.resolve(to))
        const arrived: { path: string; restore: boolean }[] = []
        router.afterEach((to, _from, failure) => {
            const restore = isBackForward(to, failure)
            if (failure === undefined) arrived.push({ path: to.path, restore })
        })
        await router.push('/a')
        return {
            router,
            arrived,
            block: () => {
                blockC = true
            },
            /** Holds a navigation to /c in its guard until the returned function is called. */
            hold: () => {
                let release!: () => void
                holdC = new Promise((resolve) => {
                    release = resolve
                })
                return release
            },
        }
    }
    const settle = async (): Promise<void> => {
        for (let i = 0; i < 20; i++) await Promise.resolve()
        await vi.advanceTimersByTimeAsync(0)
    }

    it('Back is the navigation that restores; a push is not', async () => {
        const { router, arrived } = await setup()
        await router.push('/b')
        router.back()
        await settle()
        expect(arrived).toEqual([
            { path: '/a', restore: false },
            { path: '/b', restore: false },
            { path: '/a', restore: true },
        ])
    })

    it('a Back redirected by a guard lands without a restore', async () => {
        const { router, arrived, block } = await setup()
        await router.push('/c')
        await router.push('/b')
        block()
        router.back()
        await settle()
        expect(arrived[arrived.length - 1]).toEqual({ path: '/login', restore: false })
        await router.push('/a')
        expect(arrived[arrived.length - 1]).toEqual({ path: '/a', restore: false })
    })

    // feat-306: a Back while a push is still in its guards cancels that push; the router reports
    // the cancelled push to afterEach too, and that must not make the Back forget its restore.
    it('a Back that cancels a pending push still restores', async () => {
        const { router, arrived, hold } = await setup()
        await router.push('/b')
        const release = hold()
        const pending = router.push('/c')
        await settle()
        router.back()
        release()
        await pending
        await settle()
        expect(arrived[arrived.length - 1]).toEqual({ path: '/a', restore: true })
        expect(arrived.some((entry) => entry.path === '/c')).toBe(false)
    })
})

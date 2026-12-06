import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createApp, defineComponent, h, nextTick, ref, type App } from 'vue'
import {
    createRouter,
    createWebHistory,
    RouterView,
    type Router,
    type RouterHistory,
} from 'vue-router'

import { createScrollRestore, watchContentOf, type ScrollTarget } from '../scroll-restore'

// feat-350 (Р4): the guarantees of the router wiring, with the real vue-router and its web history
// in jsdom, wired as router/index.ts wires it: `scrollBehavior` is the adapter of scroll-restore.ts,
// `cancel()` is the first global beforeEach, `listenUserIntent()` listens on the document. These
// replace the Back/Forward tracker suite of the removed `.app-main` scroll module: the router
// itself hands a saved position to a popstate navigation only.
//
// jsdom: its History has no `scrollRestoration`, and vue-router saves a position only when it is
// 'manual' (computeScrollPosition), setting it itself only when the property exists. jsdom does not
// move `scrollY` either: the test sets it before each navigation, and `window.scrollTo` (what the
// router calls with the resolved position) moves it.

let y = 0
/** The content of the page, as a page that loads its data grows it. */
const rows = ref(0)
let range = 3000
const grow = async (to: number): Promise<void> => {
    range = to
    rows.value++
    await nextTick()
    await flush()
}

const flush = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Resolves on the next popstate, after the router's own listener has started the navigation. */
const popstate = (): Promise<void> =>
    new Promise((resolve) => {
        window.addEventListener(
            'popstate',
            () => {
                resolve()
            },
            { once: true },
        )
    })

const page = (name: string, leave?: () => Promise<boolean>) =>
    defineComponent({
        name,
        beforeRouteLeave: leave === undefined ? undefined : () => leave(),
        render: () =>
            h(
                'div',
                Array.from({ length: rows.value }, (_, index) => h('p', { key: index }, name)),
            ),
    })

interface Call {
    path: string
    saved: { left: number; top: number } | null
    result: Promise<ScrollTarget>
}

let history: RouterHistory
let router: Router
let app: App
let calls: Call[]
let scrollTo: ReturnType<typeof vi.spyOn>
let stopIntent: () => void
let cancelRestore: () => void
/** Holds a navigation to /c in a global guard (after the cancelling one) while set. */
let holdC: Promise<void> | null
/** Redirects a navigation to /c to /login while true. */
let blockC: boolean
/** The answer of /b's beforeRouteLeave, a confirm dialog the user has not answered yet. */
let leaveB: Promise<boolean>

const hold = (): (() => void) => {
    let release!: () => void
    holdC = new Promise((resolve) => {
        release = resolve
    })
    return release
}

beforeEach(async () => {
    // Before createRouter: the router saves positions only under 'manual'.
    Object.defineProperty(window.history, 'scrollRestoration', {
        configurable: true,
        writable: true,
        value: 'manual',
    })
    y = 0
    for (const key of ['scrollY', 'pageYOffset']) {
        Object.defineProperty(window, key, { configurable: true, get: () => y })
    }
    scrollTo = vi
        .spyOn(window, 'scrollTo')
        .mockImplementation((options?: ScrollToOptions | number, top?: number) => {
            const next = typeof options === 'object' ? options.top : top
            if (next !== undefined) y = next
        })
    rows.value = 0
    range = 3000
    holdC = null
    blockC = false
    leaveB = Promise.resolve(true)
    calls = []
    // A fresh history entry: the router writes its own state into it.
    window.history.replaceState(null, '', '/')

    const container = document.createElement('div')
    container.id = 'app'
    document.body.append(container)
    const restore = createScrollRestore({
        win: window,
        doc: document,
        // jsdom lays nothing out: the scroll range the content gives is set by the test.
        scrollRange: () => range,
        watchContent: (callback) => watchContentOf(container, callback),
    })
    cancelRestore = restore.cancel
    history = createWebHistory()
    router = createRouter({
        history,
        routes: [
            { path: '/', component: page('home') },
            { path: '/a', component: page('a') },
            { path: '/b', component: page('b', () => leaveB) },
            { path: '/c', component: page('c') },
            { path: '/q', component: page('q') },
            { path: '/login', component: page('login') },
        ],
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- feat-350 Р4: the adapter under test
        scrollBehavior: (to, from, saved) => {
            const result = Promise.resolve(restore.behavior(to, from, saved))
            calls.push({ path: to.fullPath, saved, result })
            return result
        },
    })
    // As in router/index.ts: the first global guard.
    router.beforeEach(() => {
        restore.cancel()
    })
    router.beforeEach(async (to) => {
        if (to.path === '/c' && holdC !== null) await holdC
        return blockC && to.path === '/c' ? '/login' : true
    })
    stopIntent = restore.listenUserIntent()
    app = createApp({ render: () => h(RouterView) })
    app.use(router)
    app.mount(container)
    await router.isReady()
    await flush()
})

afterEach(() => {
    cancelRestore()
    stopIntent()
    app.unmount()
    history.destroy()
    document.getElementById('app')?.remove()
    scrollTo.mockRestore()
    delete (window.history as { scrollRestoration?: unknown }).scrollRestoration
    delete (window as { scrollY?: unknown }).scrollY
    delete (window as { pageYOffset?: unknown }).pageYOffset
})

/** A push, then the router's own scroll (it scrolls after the navigation has resolved). */
const push = async (path: string): Promise<void> => {
    await router.push(path)
    await flush()
}
const back = async (): Promise<void> => {
    const popped = popstate()
    router.back()
    await popped
    await flush()
}
const forward = async (): Promise<void> => {
    const popped = popstate()
    router.forward()
    await popped
    await flush()
}
const last = (): Call => {
    const call = calls[calls.length - 1]
    if (call === undefined) throw new Error('scrollBehavior was not called')
    return call
}

describe('the router wiring of scroll-restore', () => {
    // Р4 rule 2 before rule 3: entries that differ only in the query still get their positions.
    it('Back and Forward between query entries bring the position of each entry', async () => {
        await push('/q?page=1')
        y = 400
        await push('/q?page=2')
        // Only the query changed on a push: the window stays.
        expect(last()).toMatchObject({ path: '/q?page=2', saved: null })
        await expect(last().result).resolves.toBe(false)
        y = 900

        await back()
        expect(last()).toMatchObject({ path: '/q?page=1', saved: { top: 400 } })
        await expect(last().result).resolves.toEqual({ left: 0, top: 400 })
        expect(window.scrollY).toBe(400)

        await forward()
        expect(last()).toMatchObject({ path: '/q?page=2', saved: { top: 900 } })
        await expect(last().result).resolves.toEqual({ left: 0, top: 900 })
        expect(window.scrollY).toBe(900)
    })

    // From the removed Back/Forward tracker suite: "a Back redirected by a guard lands without a
    // restore".
    it('a Back redirected by a guard gets no saved position: the page opens at the top', async () => {
        await push('/c')
        y = 400
        await push('/b')
        y = 900
        blockC = true
        const before = calls.length

        await back()
        await vi.waitFor(() => {
            expect(last().path).toBe('/login')
        })
        expect(last().saved).toBeNull()
        await expect(last().result).resolves.toEqual({ top: 0 })
        await flush()
        expect(router.currentRoute.value.path).toBe('/login')
        expect(window.scrollY).toBe(0)
        expect(calls.slice(before).map((call) => call.path)).toEqual(['/login'])
    })

    // From the removed Back/Forward tracker suite (feat-306): "a Back that cancels a pending push
    // still restores".
    it('a Back that cancels a push still in its guard gets its own saved position', async () => {
        await push('/a')
        y = 400
        await push('/b')
        y = 900
        const release = hold()
        const pending = router.push('/c')
        await flush()

        await back()
        release()
        await pending
        await flush()
        expect(router.currentRoute.value.path).toBe('/a')
        expect(last()).toMatchObject({ path: '/a', saved: { top: 400 } })
        await expect(last().result).resolves.toEqual({ left: 0, top: 400 })
        expect(window.scrollY).toBe(400)
        expect(calls.some((call) => call.path === '/c')).toBe(false)
    })

    describe('the guard bound (Р4)', () => {
        /** On /b, Back waits for 900 that the page (not loaded yet) cannot scroll to. */
        const waitOnB = async (): Promise<Call> => {
            await push('/b')
            y = 900
            await push('/a')
            y = 0
            range = 0
            await back()
            const call = last()
            expect(call).toMatchObject({ path: '/b', saved: { top: 900 } })
            return call
        }

        it('a navigation standing in a global beforeEach ends the old wait', async () => {
            const waiting = await waitOnB()
            const release = hold()
            const pending = router.push('/c')
            await flush()
            await expect(waiting.result).resolves.toBe(false)

            await grow(3000)
            expect(scrollTo).not.toHaveBeenCalledWith(expect.objectContaining({ top: 900 }))
            expect(window.scrollY).toBe(0)
            release()
            await pending
        })

        // The documented bound: component beforeRouteLeave guards run before the global
        // beforeEach, so a navigation held there (a confirm dialog) has not cancelled the old
        // wait yet, and the old wait may still scroll the page.
        it('a navigation held in a beforeRouteLeave does not end the old wait', async () => {
            const waiting = await waitOnB()
            let answer!: (leave: boolean) => void
            leaveB = new Promise((resolve) => {
                answer = resolve
            })
            const pending = router.push('/c')
            await flush()

            await grow(3000)
            await expect(waiting.result).resolves.toEqual({ left: 0, top: 900 })
            await flush()
            expect(window.scrollY).toBe(900)
            answer(false)
            await pending
            expect(router.currentRoute.value.path).toBe('/b')
        })
    })

    // Р5 (2026-12-06): the hold of a fragment target starts after the router's own scroll, and
    // puts the target back when the content above it grows.
    it('a fragment: the router scrolls first, then the target is held as the content grows', async () => {
        const target = document.createElement('section')
        target.id = 'target'
        let top = 1100
        target.getBoundingClientRect = () => new DOMRect(0, top - y, 800, 200)
        document.body.append(target)
        scrollTo.mockClear() // the first navigation's top
        try {
            await push('/a#target')
            await new Promise((resolve) => requestAnimationFrame(resolve))
            expect(scrollTo.mock.calls).toEqual([[{ top: 1100 }]])
            expect(window.scrollY).toBe(1100)

            top = 1336
            await grow(3000)
            expect(scrollTo).toHaveBeenLastCalledWith({ top: 1336, behavior: 'instant' })
            expect(window.scrollY).toBe(1336)
        } finally {
            target.remove()
        }
    })

    it('the user scrolling before the data has loaded: the position is not applied', async () => {
        await push('/a')
        y = 900
        await push('/b')
        y = 0
        range = 0

        await back()
        const waiting = last()
        expect(waiting).toMatchObject({ path: '/a', saved: { top: 900 } })
        document.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 }))
        y = 120
        await expect(waiting.result).resolves.toBe(false)

        await grow(3000)
        expect(scrollTo).not.toHaveBeenCalledWith(expect.objectContaining({ top: 900 }))
        expect(window.scrollY).toBe(120)
    })
})

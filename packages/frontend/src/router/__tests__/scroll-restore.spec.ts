import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    createMemoryHistory,
    createRouter,
    START_LOCATION,
    type RouterScrollBehavior,
} from 'vue-router'

import {
    createScrollRestore,
    SCROLL_RESTORE_WAIT_MS,
    watchContentOf,
    type ScrollRestoreOptions,
    type ScrollTarget,
} from '../scroll-restore'

// feat-350 (Р4, Р5): the window scrolls, and the router's scrollBehavior is a thin adapter to this
// module. Window, document, the content watcher and the scroll range are injected, so nothing here
// depends on the jsdom layout (jsdom lays nothing out). Ported from the suite of the former
// `.app-main` scroll module (feat-293, feat-306).

const view = { render: () => null }
const router = createRouter({
    history: createMemoryHistory(),
    routes: [
        ...['/', '/a', '/b', '/q', '/account'].map((path) => ({ path, component: view })),
        { path: '/support', component: view, meta: { ownScroll: true } },
    ],
})
const at = (url: string) => router.resolve(url)

/** The content watcher: `grow` sets a new scroll range and signals, as a ResizeObserver would. */
const watchers = new Set<() => void>()
const watchContent = (callback: () => void): (() => void) => {
    watchers.add(callback)
    return () => {
        watchers.delete(callback)
    }
}
let range = 3000
const grow = (to: number): void => {
    range = to
    for (const watcher of [...watchers]) watcher()
}
const signal = (): void => {
    for (const watcher of [...watchers]) watcher()
}

const margins = new Map<Element, string>()
const paddings = new Map<Element, string>()
const win = {
    scrollY: 0,
    innerHeight: 500,
    getComputedStyle: (element: Element) => ({
        scrollMarginTop: margins.get(element) ?? '0px',
        scrollPaddingTop: paddings.get(element) ?? '0px',
    }),
    // While a wait is on, never called: the router scrolls once with what `behavior` resolves to
    // (no partial tries). Only the hold of a fragment target calls it, after the router's scroll.
    scrollTo: vi.fn((options: ScrollToOptions) => {
        if (options.top !== undefined) win.scrollY = options.top
    }),
    requestAnimationFrame: (callback: FrameRequestCallback): number => {
        frameId += 1
        frames.set(frameId, callback)
        return frameId
    },
    cancelAnimationFrame: (id: number): void => {
        frames.delete(id)
    },
}

/** The animation frames asked for and not yet run: `frame()` runs them, as the browser would. */
const frames = new Map<number, FrameRequestCallback>()
let frameId = 0
const frame = (): void => {
    const due = [...frames.values()]
    frames.clear()
    for (const callback of due) callback(0)
}

const make = (options: Partial<ScrollRestoreOptions> = {}) =>
    createScrollRestore({ win, doc: document, scrollRange: () => range, watchContent, ...options })

/** An element with an id, `top` px below the top of the viewport. */
const section = (id: string, top: number, margin = '0px'): HTMLElement => {
    const element = document.createElement('section')
    element.id = id
    element.getBoundingClientRect = () => new DOMRect(0, top, 800, 200)
    margins.set(element, margin)
    document.body.append(element)
    return element
}

/** Follows a result of `behavior`: `settled` once it has its position (or `false`). */
const follow = (result: ScrollTarget | Promise<ScrollTarget>) => {
    const state: { settled: boolean; value: ScrollTarget | undefined } = {
        settled: false,
        value: undefined,
    }
    void Promise.resolve(result).then((value) => {
        state.settled = true
        state.value = value
    })
    return state
}

const saved = (top: number) => ({ left: 0, top })

const byId = (id: string): HTMLElement => {
    const element = document.getElementById(id)
    if (element === null) throw new Error(`no #${id}`)
    return element
}

beforeEach(() => {
    vi.useFakeTimers()
    range = 3000
    win.scrollY = 0
    frames.clear()
    document.body.innerHTML = ''
})
afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    watchers.clear()
    margins.clear()
    paddings.clear()
})

describe('the rules, in the order of Р4', () => {
    it('is a scrollBehavior for the router', () => {
        const behavior: RouterScrollBehavior = make().behavior
        expect(behavior).toBeTypeOf('function')
    })

    it('a new page starts at the top', () => {
        expect(make().behavior(at('/b'), at('/a'), null)).toEqual({ top: 0 })
    })

    it('an ownScroll page leaves the window alone, Back and fragments too', () => {
        const restore = make()
        section('chat', 900)
        expect(restore.behavior(at('/support'), at('/a'), null)).toBe(false)
        expect(restore.behavior(at('/support'), at('/a'), saved(700))).toBe(false)
        expect(restore.behavior(at('/support#chat'), at('/a'), null)).toBe(false)
    })

    // Р5: a page that needs another rule (pagination: to the top) scrolls the window itself.
    it('only the query changed, by push and by replace: the window does not move', async () => {
        const spy = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
        const restore = make()
        const results: unknown[] = []
        const real = createRouter({
            history: createMemoryHistory(),
            routes: [{ path: '/q', component: view }],
            // eslint-disable-next-line @typescript-eslint/no-deprecated -- feat-350 Р4: the adapter
            scrollBehavior: (to, from, position) => {
                const result = restore.behavior(to, from, position)
                results.push(result)
                return result
            },
        })
        await real.push('/q?page=1')
        await real.push('/q?page=2')
        await real.replace('/q?page=3')
        await vi.advanceTimersByTimeAsync(0)
        // The first navigation comes from START_LOCATION: it is not a change of the query.
        expect(results).toEqual([{ top: 0 }, false, false])
        spy.mockRestore()
    })

    it('the first navigation is not a change of the query only', () => {
        expect(make().behavior(at('/'), START_LOCATION, null)).toEqual({ top: 0 })
    })

    it('the query changed with the same fragment: no scroll to the fragment again', () => {
        const restore = make()
        section('results', 900)
        section('filters', 1500)
        expect(restore.behavior(at('/q?sort=date#results'), at('/q?sort=name#results'), null)).toBe(
            false,
        )
        expect(restore.behavior(at('/q#filters'), at('/q#results'), null)).toEqual({ top: 1500 })
    })

    it('Back wins over the query rule: each entry gets its own position', () => {
        const restore = make()
        expect(restore.behavior(at('/q?page=1'), at('/q?page=2'), saved(400))).toEqual(saved(400))
        expect(restore.behavior(at('/q?page=2'), at('/q?page=1'), saved(900))).toEqual(saved(900))
    })

    // From the `.app-main` suite: "a restored position wins over the fragment".
    it('Back wins over the fragment', () => {
        section('sessions', 2000)
        expect(make().behavior(at('/account#sessions'), at('/a'), saved(1200))).toEqual(saved(1200))
    })

    it('a new path with a fragment goes to it', () => {
        section('sessions', 2000)
        expect(make().behavior(at('/account#sessions'), at('/a'), null)).toEqual({ top: 2000 })
    })
})

describe('Back and Forward: the wait for the position', () => {
    it('a page tall enough gets the position at once', () => {
        expect(make().behavior(at('/a'), at('/b'), saved(900))).toEqual(saved(900))
        expect(watchers.size).toBe(0)
        expect(vi.getTimerCount()).toBe(0)
    })

    it('a page that loads its data gets the position once the content has grown', async () => {
        range = 600
        const result = follow(make().behavior(at('/a'), at('/b'), saved(1800)))
        await vi.advanceTimersByTimeAsync(1000)
        grow(1200) // grown, still not enough: no partial scroll
        await vi.advanceTimersByTimeAsync(500)
        expect(result.settled).toBe(false)
        expect(win.scrollTo).not.toHaveBeenCalled()

        grow(2500)
        await vi.advanceTimersByTimeAsync(0)
        expect(result).toEqual({ settled: true, value: saved(1800) })
        expect(watchers.size).toBe(0)
        expect(vi.getTimerCount()).toBe(0)
    })

    it('after the limit the position is the furthest the page can scroll now', async () => {
        range = 600
        const result = follow(make().behavior(at('/a'), at('/b'), saved(1800)))
        await vi.advanceTimersByTimeAsync(SCROLL_RESTORE_WAIT_MS - 1)
        expect(result.settled).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        expect(result).toEqual({ settled: true, value: saved(600) })
        expect(watchers.size).toBe(0)
        expect(vi.getTimerCount()).toBe(0)
        grow(3000) // too late
        expect(result.value).toEqual(saved(600))
    })

    it('a signal that does not make the page tall enough keeps waiting', async () => {
        range = 600
        const result = follow(make().behavior(at('/a'), at('/b'), saved(1800)))
        signal()
        await vi.advanceTimersByTimeAsync(0)
        expect(result.settled).toBe(false)
        expect(watchers.size).toBe(1)
    })

    it('the limit is the one given', async () => {
        range = 600
        const result = follow(make({ waitMs: 100 }).behavior(at('/a'), at('/b'), saved(1800)))
        await vi.advanceTimersByTimeAsync(100)
        expect(result.value).toEqual(saved(600))
    })
})

describe('a fragment: the wait for its element', () => {
    it('the offset is the scroll-margin-top of the element, in document coordinates', () => {
        win.scrollY = 100
        section('sessions', 300, '80px')
        expect(make().behavior(at('/account#sessions'), at('/a'), null)).toEqual({ top: 320 })
    })

    // T5 (Р5): the sticky header is the document's scroll-padding-top, so that scroll anchoring
    // picks its anchor below the header, not in the tail of the section above hidden under it.
    it('the scroll-padding-top of the document (the header) is taken off too', () => {
        win.scrollY = 100
        paddings.set(document.documentElement, '52px')
        section('sessions', 300, '16px')
        expect(make().behavior(at('/account#sessions'), at('/a'), null)).toEqual({ top: 332 })
    })

    // T2 (Р5): the router decodes the fragment once; the id is looked up as it is.
    it('finds the id the router decoded, never decoding it again', () => {
        section('100%', 400)
        section('phase%2Ftwo', 700)
        const restore = make()
        expect(restore.behavior(at('/account#100%25'), at('/a'), null)).toEqual({ top: 400 })
        expect(restore.behavior(at('/account#phase%252Ftwo'), at('/a'), null)).toEqual({
            top: 700,
        })
    })

    it('an element that appears with the content is scrolled to', async () => {
        const result = follow(make().behavior(at('/account#sessions'), at('/a'), null))
        await vi.advanceTimersByTimeAsync(500)
        expect(result.settled).toBe(false)
        section('sessions', 1100)
        signal() // the same scroll range: an element can replace a skeleton of its height
        await vi.advanceTimersByTimeAsync(0)
        expect(result).toEqual({ settled: true, value: { top: 1100 } })
        // The wait is over; what is left is the hold of the target (below): its first frame and
        // its limit.
        expect(watchers.size).toBe(0)
        expect(frames.size).toBe(1)
        expect(vi.getTimerCount()).toBe(1)
    })

    it('no element within the limit: the top', async () => {
        const result = follow(make().behavior(at('/account#nowhere'), at('/a'), null))
        await vi.advanceTimersByTimeAsync(SCROLL_RESTORE_WAIT_MS - 1)
        expect(result.settled).toBe(false)
        expect(win.scrollTo).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(result).toEqual({ settled: true, value: { top: 0 } })
        expect(watchers.size).toBe(0)
        expect(vi.getTimerCount()).toBe(0)
    })
})

// feat-350 (Р5, owner decision 2026-12-06): the router lands on a fragment once; the sections
// above it can then grow when their data comes, and Firefox's scroll anchoring does not always
// compensate. So, after the landing, the target is held where the router put it: for at most the
// same limit, on each content change and on the frame after it, an instant scroll puts it back.
describe('a fragment: the target is held while the content above it settles', () => {
    /** An element `top` px from the top of the document, below the scrolled window. */
    const placed = (id: string, top: number, margin = '0px') => {
        const element = document.createElement('section')
        element.id = id
        const at = { top }
        element.getBoundingClientRect = () => new DOMRect(0, at.top - win.scrollY, 800, 200)
        margins.set(element, margin)
        document.body.append(element)
        return { element, at }
    }
    /** What vue-router does with the result: it scrolls the window, after `behavior` has returned. */
    const land = async (result: ScrollTarget | Promise<ScrollTarget>): Promise<void> => {
        const target = await result
        if (target !== false) win.scrollTo({ top: target.top })
        win.scrollTo.mockClear()
    }
    const released = () => {
        expect(watchers.size).toBe(0)
        expect(frames.size).toBe(0)
        expect(vi.getTimerCount()).toBe(0)
    }

    it('content that grows above the target after the landing: the target is put back', async () => {
        paddings.set(document.documentElement, '52px')
        const sessions = placed('sessions', 1100, '16px')
        await land(make().behavior(at('/account#sessions'), at('/a'), null))
        expect(win.scrollY).toBe(1032)

        // The first check runs on the next frame, after the router's own scroll.
        expect(watchers.size).toBe(0)
        frame()
        expect(win.scrollTo).not.toHaveBeenCalled()
        expect(watchers.size).toBe(1)

        sessions.at.top = 1336 // the security section above has its data: 119 -> 355
        signal()
        expect(win.scrollTo).toHaveBeenLastCalledWith({ top: 1268, behavior: 'instant' })
        expect(win.scrollY).toBe(1268)

        sessions.at.top = 1336.5 // within 1 px: left alone
        signal()
        frame()
        expect(win.scrollTo).toHaveBeenCalledTimes(1)
    })

    // Firefox: the data came in the frame of the router's scroll, no change is signalled after it.
    it('a drift already there on the first frame is put back', async () => {
        const sessions = placed('sessions', 1100)
        await land(make().behavior(at('/account#sessions'), at('/a'), null))
        sessions.at.top = 1539
        frame()
        expect(win.scrollTo).toHaveBeenCalledWith({ top: 1539, behavior: 'instant' })
    })

    it('a change is checked again on the next frame (scroll anchoring acts after layout)', async () => {
        const sessions = placed('sessions', 1100)
        await land(make().behavior(at('/account#sessions'), at('/a'), null))
        frame()
        signal()
        expect(win.scrollTo).not.toHaveBeenCalled()
        sessions.at.top = 1200 // moved after the signal, before the frame
        frame()
        expect(win.scrollTo).toHaveBeenCalledWith({ top: 1200, behavior: 'instant' })
    })

    it('a target the page cannot scroll to any more is not chased', async () => {
        const sessions = placed('sessions', 1100)
        await land(make().behavior(at('/account#sessions'), at('/a'), null))
        frame()
        range = 1100
        sessions.at.top = 1300
        signal()
        frame()
        expect(win.scrollTo).not.toHaveBeenCalled()
    })

    it('an element that appears late is held too', async () => {
        const result = make().behavior(at('/account#sessions'), at('/a'), null)
        await vi.advanceTimersByTimeAsync(500)
        const sessions = placed('sessions', 1100)
        signal()
        await land(result)
        frame()
        sessions.at.top = 1400
        signal()
        expect(win.scrollY).toBe(1400)
    })

    it('ends at the limit, counted from the landing, and leaves nothing behind', async () => {
        const sessions = placed('sessions', 1100)
        await land(make().behavior(at('/account#sessions'), at('/a'), null))
        frame()
        await vi.advanceTimersByTimeAsync(SCROLL_RESTORE_WAIT_MS - 1)
        sessions.at.top = 1200
        signal()
        expect(win.scrollTo).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(1)
        released()
        sessions.at.top = 1300
        signal()
        frame()
        expect(win.scrollTo).toHaveBeenCalledTimes(1)
    })

    it('ends on the user scrolling, also before its first frame', async () => {
        const restore = make()
        const stop = restore.listenUserIntent()
        const sessions = placed('sessions', 1100)
        await land(restore.behavior(at('/account#sessions'), at('/a'), null))
        frame()
        document.body.dispatchEvent(new Event('wheel', { bubbles: true }))
        released()
        sessions.at.top = 1300
        signal()
        frame()
        expect(win.scrollTo).not.toHaveBeenCalled()

        win.scrollY = 0
        await land(restore.behavior(at('/account#sessions'), at('/a'), null))
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
        released()
        stop()
    })

    it('ends on a newer navigation: cancel() and the next scrollBehavior call', async () => {
        const restore = make()
        const sessions = placed('sessions', 1100)
        await land(restore.behavior(at('/account#sessions'), at('/a'), null))
        frame()
        restore.cancel()
        released()
        sessions.at.top = 1300
        signal()
        expect(win.scrollTo).not.toHaveBeenCalled()

        await land(restore.behavior(at('/account#sessions'), at('/a'), null))
        frame()
        expect(restore.behavior(at('/b'), at('/account'), null)).toEqual({ top: 0 })
        released()
    })

    // Firefox (measured 2026-12-06): after the hold had put the target back, the engine moved the
    // window up by a growth it had already been compensated for; the element did not move in the
    // document. That is put back too: only the user's input (above) ends the hold.
    it('a window moved by something other than the user is put back too', async () => {
        placed('sessions', 1100)
        await land(make().behavior(at('/account#sessions'), at('/a'), null))
        frame()
        win.scrollY = 917
        signal()
        expect(win.scrollTo).toHaveBeenCalledWith({ top: 1100, behavior: 'instant' })
        expect(watchers.size).toBe(1)
    })

    // Chromium and WebKit: scroll anchoring has already moved the window with the content.
    it('the content moved it and scroll anchoring followed: nothing to undo, still held', async () => {
        const sessions = placed('sessions', 1100)
        await land(make().behavior(at('/account#sessions'), at('/a'), null))
        frame()
        sessions.at.top = 1336
        win.scrollY = 1336
        signal()
        expect(win.scrollTo).not.toHaveBeenCalled()
        expect(watchers.size).toBe(1)
        sessions.at.top = 1500 // later, uncompensated
        signal()
        expect(win.scrollY).toBe(1500)
    })

    it('ends when the element is removed', async () => {
        const sessions = placed('sessions', 1100)
        await land(make().behavior(at('/account#sessions'), at('/a'), null))
        frame()
        sessions.element.remove()
        signal()
        expect(win.scrollTo).not.toHaveBeenCalled()
        released()
    })

    // Back and Forward wait for the height instead (Р4 rule 2); the owner asked for fragments.
    it('Back and Forward, a new page and a missing fragment are not held', async () => {
        const restore = make()
        await land(restore.behavior(at('/a'), at('/b'), saved(900)))
        await land(restore.behavior(at('/b'), at('/a'), null))
        await land(restore.behavior(at('/account#sessions'), at('/a'), saved(400)))
        frame()
        released()

        const missing = restore.behavior(at('/account#nowhere'), at('/a'), null)
        await vi.advanceTimersByTimeAsync(SCROLL_RESTORE_WAIT_MS)
        await land(missing)
        frame()
        released()
        expect(win.scrollTo).not.toHaveBeenCalled()
    })
})

describe('cancelling a wait', () => {
    it('cancel() (a navigation in the global beforeEach) ends the old wait with false', async () => {
        range = 600
        const restore = make()
        const result = follow(restore.behavior(at('/a'), at('/b'), saved(1800)))
        await vi.advanceTimersByTimeAsync(100)
        restore.cancel()
        await vi.advanceTimersByTimeAsync(0)
        expect(result).toEqual({ settled: true, value: false })
        expect(watchers.size).toBe(0)
        expect(vi.getTimerCount()).toBe(0)
        grow(3000)
        await vi.advanceTimersByTimeAsync(SCROLL_RESTORE_WAIT_MS)
        expect(result.value).toBe(false)
    })

    it('a newer scrollBehavior call ends the older wait too', async () => {
        range = 600
        const restore = make()
        const older = follow(restore.behavior(at('/a'), at('/b'), saved(1800)))
        expect(restore.behavior(at('/b'), at('/a'), null)).toEqual({ top: 0 })
        await vi.advanceTimersByTimeAsync(0)
        expect(older.value).toBe(false)
        expect(watchers.size).toBe(0)
    })

    it('cancel() with nothing to wait for does nothing', () => {
        const restore = make()
        restore.cancel()
        expect(restore.behavior(at('/a'), at('/b'), saved(900))).toEqual(saved(900))
    })

    // Port of the `.app-main` suite's "a newer navigation or the user scrolling cancels the wait for a
    // fragment": the wait for a fragment is cancelled like the wait for a position.
    it('a newer navigation or the user scrolling cancels the wait for a fragment', async () => {
        const restore = make()
        const stop = restore.listenUserIntent()

        const first = follow(restore.behavior(at('/account#sessions'), at('/a'), null))
        restore.cancel()
        section('sessions', 1100)
        signal()
        await vi.advanceTimersByTimeAsync(0)
        expect(first.value).toBe(false)

        document.body.innerHTML = ''
        const second = follow(restore.behavior(at('/account#sessions'), at('/a'), null))
        document.body.dispatchEvent(new Event('wheel', { bubbles: true }))
        section('sessions', 1100)
        signal()
        await vi.advanceTimersByTimeAsync(0)
        expect(second.value).toBe(false)
        expect(watchers.size).toBe(0)
        expect(vi.getTimerCount()).toBe(0)

        expect(restore.behavior(at('/account#sessions'), at('/a'), null)).toEqual({ top: 1100 })
        stop()
    })
})

describe('the user scrolling cancels a wait (listenUserIntent)', () => {
    const waiting = () => {
        range = 600
        const restore = make()
        const stop = restore.listenUserIntent()
        const result = follow(restore.behavior(at('/a'), at('/b'), saved(1800)))
        return { restore, stop, result }
    }
    const fire = (target: EventTarget, event: Event): void => {
        target.dispatchEvent(event)
    }

    it('a wheel or a touch anywhere in the document', async () => {
        for (const type of ['wheel', 'touchstart']) {
            document.body.innerHTML = '<p id="inside">x</p>'
            const { stop, result } = waiting()
            fire(byId('inside'), new Event(type, { bubbles: true }))
            await vi.advanceTimersByTimeAsync(0)
            expect({ type, value: result.value }).toEqual({ type, value: false })
            stop()
        }
    })

    it('a scroll key outside a field; not other keys, not keys in a field', async () => {
        document.body.innerHTML =
            '<input id="field"><textarea id="area"></textarea><div id="rich" contenteditable="true"></div>'
        // jsdom does not implement isContentEditable.
        Object.defineProperty(byId('rich'), 'isContentEditable', {
            value: true,
        })
        for (const key of ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']) {
            const { stop, result } = waiting()
            for (const id of ['field', 'area', 'rich']) {
                const keydown = new KeyboardEvent('keydown', { key, bubbles: true })
                fire(byId(id), keydown)
            }
            fire(document.body, new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
            await vi.advanceTimersByTimeAsync(0)
            expect({ key, settled: result.settled }).toEqual({ key, settled: false })
            fire(document.body, new KeyboardEvent('keydown', { key, bubbles: true }))
            await vi.advanceTimersByTimeAsync(0)
            expect({ key, value: result.value }).toEqual({ key, value: false })
            stop()
        }
    })

    // Tab moves the focus, and the browser scrolls the focused element into view: a hold or a wait
    // that scrolled back would leave the focus off screen. In a field too.
    it('Tab and Shift+Tab, in a field too', async () => {
        document.body.innerHTML = '<input id="field">'
        for (const [target, shiftKey] of [
            [document.body, false],
            [byId('field'), true],
        ] as const) {
            const { stop, result } = waiting()
            fire(target, new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true }))
            await vi.advanceTimersByTimeAsync(0)
            expect(result.value).toBe(false)
            stop()
        }
    })

    // The window scrollbar lies outside the client area of the root element; a press inside it is
    // a click on the page.
    it('a pointerdown on the window scrollbar; not one on the page', async () => {
        const root = document.documentElement
        Object.defineProperty(root, 'clientWidth', { configurable: true, value: 1000 })
        Object.defineProperty(root, 'clientHeight', { configurable: true, value: 700 })
        const press = (clientX: number, clientY: number): void => {
            fire(root, new MouseEvent('pointerdown', { bubbles: true, clientX, clientY }))
        }
        try {
            const { stop, result } = waiting()
            press(10, 10)
            press(999, 699)
            await vi.advanceTimersByTimeAsync(0)
            expect(result.settled).toBe(false)
            press(1005, 300) // the vertical scrollbar
            await vi.advanceTimersByTimeAsync(0)
            expect(result.value).toBe(false)
            stop()

            const bottom = waiting()
            press(300, 705) // the horizontal one
            await vi.advanceTimersByTimeAsync(0)
            expect(bottom.result.value).toBe(false)
            bottom.stop()
        } finally {
            Reflect.deleteProperty(root, 'clientWidth')
            Reflect.deleteProperty(root, 'clientHeight')
        }
    })

    // Scroll anchoring, focus and a page's own scrollIntoView move the window too: a scroll event
    // is not the user.
    it('a scroll event without input does not', async () => {
        const { stop, result } = waiting()
        fire(document, new Event('scroll'))
        fire(window, new Event('scroll'))
        await vi.advanceTimersByTimeAsync(0)
        expect(result.settled).toBe(false)
        grow(3000)
        await vi.advanceTimersByTimeAsync(0)
        expect(result.value).toEqual(saved(1800))
        stop()
    })

    it('stops listening when stopped', async () => {
        const { stop, result } = waiting()
        stop()
        fire(document.body, new Event('wheel', { bubbles: true }))
        fire(document.body, new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }))
        await vi.advanceTimersByTimeAsync(0)
        expect(result.settled).toBe(false)
    })
})

// feat-306, moved to the window (Р4): what the wait watches. The page in `#app` can be a `v-if`
// (a comment node at first), can be swapped for another root, or can keep a fixed height while its
// content overflows it: so the whole subtree is watched (a MutationObserver) and the size of `#app`
// and of whichever roots are in it now (a ResizeObserver, re-attached on each change: an image or
// a font changes a size without a DOM change).
describe('watchContentOf', () => {
    /** A ResizeObserver stand-in: `resize()` reports a new size of every watched element. */
    const observers = new Set<FakeResizeObserver>()
    const observed = new Set<Element>()
    class FakeResizeObserver {
        readonly targets = new Set<Element>()
        constructor(readonly callback: () => void) {
            observers.add(this)
        }
        observe(target: Element): void {
            this.targets.add(target)
            observed.add(target)
        }
        unobserve(target: Element): void {
            this.targets.delete(target)
            observed.delete(target)
        }
        disconnect(): void {
            for (const target of this.targets) observed.delete(target)
            this.targets.clear()
        }
    }
    const resize = (): void => {
        for (const observer of observers) if (observer.targets.size > 0) observer.callback()
    }
    /** MutationObservers that observe and have not been disconnected. */
    let mutationsLive = 0
    /** A real MutationObserver that counts how many observe and are not disconnected. */
    class CountedMutationObserver extends MutationObserver {
        override observe(...args: Parameters<MutationObserver['observe']>): void {
            mutationsLive += 1
            super.observe(...args)
        }
        override disconnect(): void {
            mutationsLive -= 1
            super.disconnect()
        }
    }
    /** Lets the MutationObserver deliver (a microtask). */
    const mutations = async (): Promise<void> => {
        await Promise.resolve()
    }

    const setup = () => {
        document.body.innerHTML = '<div id="app"><!--v-if--></div>'
        const app = document.getElementById('app')
        if (app === null) throw new Error('no #app')
        const callback = vi.fn()
        const stop = watchContentOf(app, callback)
        return { app, callback, stop }
    }

    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', FakeResizeObserver)
        observed.clear()
        observers.clear()
        mutationsLive = 0
        vi.stubGlobal('MutationObserver', CountedMutationObserver)
    })
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('watches the size of #app itself', () => {
        const { app, stop } = setup()
        expect(observed.has(app)).toBe(true)
        stop()
    })

    it('sees a v-if root appear with its content', async () => {
        const { app, callback, stop } = setup()
        const page = document.createElement('section')
        app.append(page)
        await mutations()
        expect(callback).toHaveBeenCalled()
        expect(observed.has(page)).toBe(true)
        stop()
    })

    it('watches the size of a root that replaced the first one', async () => {
        const { app, callback, stop } = setup()
        const first = document.createElement('section')
        app.append(first)
        await mutations()
        const second = document.createElement('section')
        first.replaceWith(second)
        await mutations()
        expect(observed.has(second)).toBe(true)
        expect(observed.has(first)).toBe(false)
        callback.mockClear()
        resize() // the new root grows (an image, a font): no DOM change
        expect(callback).toHaveBeenCalledTimes(1)
        stop()
    })

    it('sees content added deep inside a root of fixed height', async () => {
        const { app, callback, stop } = setup()
        app.innerHTML = '<section style="height: 100px"><ul></ul></section>'
        await mutations()
        callback.mockClear()
        app.querySelector('ul')?.append(document.createElement('li'))
        await mutations()
        expect(callback).toHaveBeenCalledTimes(1)
        stop()
    })

    it('stops watching when stopped', async () => {
        const { app, callback, stop } = setup()
        app.append(document.createElement('section'))
        await mutations()
        stop()
        expect(observed.size).toBe(0)
        expect(mutationsLive).toBe(0)
        callback.mockClear()
        app.append(document.createElement('section'))
        await mutations()
        resize()
        expect(callback).not.toHaveBeenCalled()
    })

    // The restore with the real watcher: the document scroll range (Р4) is what is compared, and
    // every way a wait ends leaves no timer and no observer behind.
    describe('with the restore', () => {
        const restoreOn = (app: HTMLElement) =>
            make({ watchContent: (callback) => watchContentOf(app, callback) })
        const appWithRoot = () => {
            document.body.innerHTML = '<div id="app"><main></main></div>'
            return byId('app')
        }
        const ended = () => {
            expect(vi.getTimerCount()).toBe(0)
            expect(observed.size).toBe(0)
            expect(mutationsLive).toBe(0)
        }

        it('content growth brings the position before the limit; then nothing is left', async () => {
            const app = appWithRoot()
            range = 600
            const result = follow(restoreOn(app).behavior(at('/a'), at('/b'), saved(1800)))
            expect(observed.size).toBeGreaterThan(0)
            expect(mutationsLive).toBe(1)
            range = 2400
            app.querySelector('main')?.append(document.createElement('ul'))
            await vi.advanceTimersByTimeAsync(0)
            expect(result.value).toEqual(saved(1800))
            ended()
        })

        it('the limit leaves nothing', async () => {
            range = 600
            const result = follow(
                restoreOn(appWithRoot()).behavior(at('/a'), at('/b'), saved(1800)),
            )
            await vi.advanceTimersByTimeAsync(SCROLL_RESTORE_WAIT_MS)
            expect(result.value).toEqual(saved(600))
            ended()
        })

        it('cancelling leaves nothing, for a position and for a fragment', async () => {
            const app = appWithRoot()
            const restore = restoreOn(app)
            range = 600
            const position = follow(restore.behavior(at('/a'), at('/b'), saved(1800)))
            restore.cancel()
            await vi.advanceTimersByTimeAsync(0)
            expect(position.value).toBe(false)
            ended()

            const stop = restore.listenUserIntent()
            const fragment = follow(restore.behavior(at('/account#sessions'), at('/a'), null))
            document.body.dispatchEvent(new Event('touchstart', { bubbles: true }))
            await vi.advanceTimersByTimeAsync(0)
            expect(fragment.value).toBe(false)
            ended()
            stop()
        })
    })
})

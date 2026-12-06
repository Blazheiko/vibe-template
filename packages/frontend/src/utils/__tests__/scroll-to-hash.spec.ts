import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { findHashTarget, scrollToHash } from '../scroll-to-hash'

// feat-236 (Р7): `/account#sessions` scrolls to the section once it is there.
afterEach(() => {
    document.body.innerHTML = ''
    vi.useRealTimers()
})

// feat-350 (Р5): the id comes from the router, which decodes the fragment once; it is looked up
// as is, never decoded again and never read as a CSS selector.
describe('findHashTarget', () => {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:path(.*)*', component: { render: () => null } }],
    })
    const idOf = (url: string): string => router.resolve(url).hash.slice(1)
    const withId = (id: string): HTMLElement => {
        const element = document.createElement('section')
        element.id = id
        document.body.append(element)
        return element
    }

    it.each([
        ['/account#1abc', '1abc'],
        ['/account#%D1%81%D0%B5%D0%BA', 'сек'],
        ['/account#100%25', '100%'],
        ['/account#phase%252Ftwo', 'phase%2Ftwo'],
    ])('%s → the element with id="%s"', (url, id) => {
        const element = withId(id)
        withId('phase/two')
        expect(idOf(url)).toBe(id)
        expect(findHashTarget(idOf(url))).toBe(element)
    })

    it('an empty id: null', () => {
        withId('')
        expect(findHashTarget('')).toBeNull()
        expect(findHashTarget(idOf('/account'))).toBeNull()
    })

    it('a malformed escape or a selector-like id throws nothing', () => {
        expect(() => findHashTarget('%E0%A4%A')).not.toThrow()
        expect(() => findHashTarget('100%')).not.toThrow()
        expect(() => findHashTarget('a[b')).not.toThrow()
        expect(findHashTarget('a[b')).toBeNull()
    })

    it('looks in the given root', () => {
        const other = document.implementation.createHTMLDocument('')
        const element = other.createElement('p')
        element.id = 'sessions'
        other.body.append(element)
        expect(findHashTarget('sessions', other)).toBe(element)
        expect(findHashTarget('sessions')).toBeNull()
    })
})

describe('scrollToHash', () => {
    it('no fragment: no scrolling', async () => {
        await expect(scrollToHash('')).resolves.toBe(false)
        await expect(scrollToHash('#')).resolves.toBe(false)
    })

    it('waits for a section that appears later, then scrolls to it', async () => {
        vi.useFakeTimers()
        const result = scrollToHash('#sessions')
        await vi.advanceTimersByTimeAsync(200)
        const section = document.createElement('section')
        section.id = 'sessions'
        const scrollIntoView = vi.fn()
        section.scrollIntoView = scrollIntoView
        document.body.append(section)
        await vi.advanceTimersByTimeAsync(100)
        await expect(result).resolves.toBe(true)
        expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' })
    })

    it('takes the id without `#` as well', async () => {
        const section = document.createElement('section')
        section.id = '1abc'
        const scrollIntoView = vi.fn()
        section.scrollIntoView = scrollIntoView
        document.body.append(section)
        await expect(scrollToHash('1abc')).resolves.toBe(true)
        expect(scrollIntoView).toHaveBeenCalledOnce()
    })

    it('gives up after the wait', async () => {
        vi.useFakeTimers()
        const missing = scrollToHash('#nothing', { waitMs: 500 })
        await vi.advanceTimersByTimeAsync(600)
        await expect(missing).resolves.toBe(false)
    })

    it('stops waiting once cancelled', async () => {
        vi.useFakeTimers()
        let cancelled = false
        const result = scrollToHash('sessions', { cancelled: () => cancelled })
        await vi.advanceTimersByTimeAsync(100)
        cancelled = true
        const section = document.createElement('section')
        section.id = 'sessions'
        const scrollIntoView = vi.fn()
        section.scrollIntoView = scrollIntoView
        document.body.append(section)
        await vi.advanceTimersByTimeAsync(100)
        await expect(result).resolves.toBe(false)
        expect(scrollIntoView).not.toHaveBeenCalled()
    })
})

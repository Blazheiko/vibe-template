// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createResource, isAbortError } from '../resource-state'

// feat-465: the guarantees the push and support stores rely on, pinned before the utility is
// slimmed: one read at a time, a window in which the answer is kept, a forced read that drops
// the one in flight, and an aborted read that leaves no error behind.

const defer = <T = void>() => {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
    })
    return { promise, resolve, reject }
}

describe('createResource', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date('2026-12-16T10:00:00.000Z'))
    })
    afterEach(() => {
        vi.useRealTimers()
    })

    it('reads once for callers that come while the read is in flight', async () => {
        const resource = createResource(30_000)
        const loader = vi.fn(() => defer().promise)
        const read = defer()
        loader.mockReturnValueOnce(read.promise)
        const first = resource.ensureLoaded(loader)
        const second = resource.ensureLoaded(loader)
        expect(resource.state.isLoading).toBe(true)
        read.resolve()
        await Promise.all([first, second])
        expect(loader).toHaveBeenCalledTimes(1)
        expect(resource.state.isLoading).toBe(false)
        expect(resource.state.isLoaded).toBe(true)
    })

    it('keeps the answer for the window and reads again after it', async () => {
        const resource = createResource(30_000)
        const loader = vi.fn(() => Promise.resolve())
        await resource.ensureLoaded(loader)
        vi.advanceTimersByTime(29_999)
        await resource.ensureLoaded(loader)
        expect(loader).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(1)
        await resource.ensureLoaded(loader)
        expect(loader).toHaveBeenCalledTimes(2)
    })

    it('reads again at once when forced, and aborts the read in flight', async () => {
        const resource = createResource(30_000)
        const old = defer()
        const signals: AbortSignal[] = []
        const first = resource.ensureLoaded(({ signal }) => {
            signals.push(signal)
            return old.promise
        })
        const forced = resource.ensureLoaded(
            ({ signal }) => {
                signals.push(signal)
                return Promise.resolve()
            },
            { force: true },
        )
        expect(signals[0]?.aborted).toBe(true)
        old.resolve()
        await expect(first).rejects.toSatisfy(isAbortError)
        await forced
        expect(resource.state.isLoaded).toBe(true)
        expect(resource.state.isLoading).toBe(false)
        expect(resource.state.error).toBeNull()
    })

    it('reads again after markStale() even within the window', async () => {
        const resource = createResource(30_000)
        const loader = vi.fn(() => Promise.resolve())
        await resource.ensureLoaded(loader)
        resource.markStale()
        await resource.ensureLoaded(loader)
        expect(loader).toHaveBeenCalledTimes(2)
        expect(resource.state.isStale).toBe(false)
    })

    it('keeps the message of a failed read and is not loaded', async () => {
        const resource = createResource(30_000)
        await expect(
            resource.ensureLoaded(() => Promise.reject(new Error('Database down'))),
        ).rejects.toThrow('Database down')
        expect(resource.state.error).toBe('Database down')
        expect(resource.state.isLoaded).toBe(false)
        expect(resource.state.isLoading).toBe(false)
        // A later read is not held back by the failure.
        const loader = vi.fn(() => Promise.resolve())
        await resource.ensureLoaded(loader)
        expect(loader).toHaveBeenCalledTimes(1)
        expect(resource.state.error).toBeNull()
    })

    it('records no error for an aborted read, and its late answer is not loaded', async () => {
        const resource = createResource(30_000)
        const late = defer()
        const reading = resource.ensureLoaded(() => late.promise)
        resource.state.abortController?.abort()
        late.resolve()
        await expect(reading).rejects.toSatisfy(isAbortError)
        expect(resource.state.error).toBeNull()
        expect(resource.state.isLoaded).toBe(false)
    })

    it('reset() aborts the read in flight and forgets everything', async () => {
        const resource = createResource(30_000)
        await resource.ensureLoaded(() => Promise.resolve())
        const late = defer()
        resource.markStale()
        const reading = resource.ensureLoaded(() => late.promise)
        const signal = resource.state.abortController?.signal
        resource.reset()
        expect(signal?.aborted).toBe(true)
        expect(resource.state).toMatchObject({
            isLoaded: false,
            isLoading: false,
            isStale: false,
            error: null,
            loadedAt: null,
            pendingPromise: null,
            abortController: null,
        })
        late.resolve()
        await expect(reading).rejects.toSatisfy(isAbortError)
        // After a reset the next call reads.
        const again = vi.fn(() => Promise.resolve())
        await resource.ensureLoaded(again)
        expect(again).toHaveBeenCalledTimes(1)
    })
})

describe('isAbortError', () => {
    it('knows a DOMException and an Error named AbortError, and nothing else', () => {
        expect(isAbortError(new DOMException('x', 'AbortError'))).toBe(true)
        const named = new Error('x')
        named.name = 'AbortError'
        expect(isAbortError(named)).toBe(true)
        expect(isAbortError(new Error('x'))).toBe(false)
        expect(isAbortError('AbortError')).toBe(false)
    })
})

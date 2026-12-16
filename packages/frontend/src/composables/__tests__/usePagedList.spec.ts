// @vitest-environment node
import { effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountContracts } from 'shared/contracts'

const callApi = vi.hoisted(() => vi.fn())
vi.mock('@/utils/api-client', () => ({ callApi }))

const { usePagedList } = await import('../usePagedList')

// The behaviour table of usePagedList (docs/adr/0010-frontend-data-layer.md), one test a line.

interface Deferred<T> {
    promise: Promise<T>
    resolve: (value: T) => void
}
const defer = <T>(): Deferred<T> => {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((r) => {
        resolve = r
    })
    return { promise, resolve }
}

const session = (id: string) => ({ id })
const page = (ids: string[], nextCursor: string | null, extra: Record<string, unknown> = {}) => ({
    data: { status: 'success', items: ids.map(session), nextCursor, ...extra },
    error: null,
})
const failure = (transportCode: number, reason?: string) => ({
    data: { status: 'error', code: 'bad_request', message: 'No', ...(reason ? { reason } : {}) },
    error: { message: 'No', transportCode },
})

const contract = accountContracts.listSessions
const setup = (
    input: () => { query?: Record<string, never> } = () => ({}),
    options: Parameters<typeof usePagedList>[2] = {},
) => {
    const scope = effectScope()
    const list = scope.run(() => usePagedList(contract, input as never, options as never))
    if (list === undefined) throw new Error('no list')
    return { list: list as unknown as ReturnType<typeof usePagedList>, scope }
}

describe('usePagedList', () => {
    beforeEach(() => callApi.mockReset())
    afterEach(() => vi.useRealTimers())

    it('shows loading for the first read, then the page', async () => {
        const first = defer<unknown>()
        callApi.mockReturnValueOnce(first.promise)
        const { list } = setup()
        expect(list.loading.value).toBe(true)
        first.resolve(page(['a', 'b'], 'c1', { current: { id: 'me' } }))
        await first.promise
        await nextTick()
        expect(list.loading.value).toBe(false)
        expect(list.items.value).toEqual([{ id: 'a' }, { id: 'b' }])
        expect(list.hasMore.value).toBe(true)
        expect(list.extras.value).toEqual({ current: { id: 'me' } })
    })

    it('aborts the request in flight and reads a new first page when the input changes', async () => {
        const first = defer<unknown>()
        callApi.mockReturnValueOnce(first.promise).mockResolvedValueOnce(page(['n'], null))
        const filter = ref('a')
        const { list } = setup(() => ({ query: { q: filter.value } as never }))
        const signal = (callApi.mock.calls[0]?.[2] as { signal: AbortSignal }).signal
        filter.value = 'b'
        await nextTick()
        await vi.waitFor(() => {
            expect(list.items.value).toEqual([{ id: 'n' }])
        })
        expect(signal.aborted).toBe(true)
        // The answer of the aborted read changes nothing.
        first.resolve(page(['old'], null))
        await first.promise
        expect(list.items.value).toEqual([{ id: 'n' }])
    })

    it('clears the items of the old selection when the new first page fails', async () => {
        callApi.mockResolvedValueOnce(page(['a'], null)).mockResolvedValueOnce(failure(500))
        const filter = ref('a')
        const { list } = setup(() => ({ query: { q: filter.value } as never }))
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(1)
        })
        filter.value = 'b'
        await vi.waitFor(() => {
            expect(list.error.value).not.toBeNull()
        })
        expect(list.items.value).toEqual([])
        expect(list.extras.value).toBeNull()
        expect(list.hasMore.value).toBe(false)
    })

    it('keeps the list while reload() waits for its answer and replaces it after', async () => {
        const second = defer<unknown>()
        callApi.mockResolvedValueOnce(page(['a'], null)).mockReturnValueOnce(second.promise)
        const { list } = setup()
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(1)
        })
        const reading = list.reload({ quiet: true })
        expect(list.items.value).toEqual([{ id: 'a' }])
        expect(list.loading.value).toBe(false)
        second.resolve(page(['b'], null))
        await reading
        expect(list.items.value).toEqual([{ id: 'b' }])
    })

    it('keeps the list and sets the error when a quiet reload fails', async () => {
        callApi.mockResolvedValueOnce(page(['a'], 'c1')).mockResolvedValueOnce(failure(503))
        const { list } = setup()
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(1)
        })
        await list.reload({ quiet: true })
        expect(list.items.value).toEqual([{ id: 'a' }])
        expect(list.error.value).toMatchObject({ transportCode: 503 })
        expect(list.nextCursor.value).toBe('c1')
    })

    it('keeps the list and the cursor when loadMore() fails, and can be tried again', async () => {
        callApi
            .mockResolvedValueOnce(page(['a'], 'c1'))
            .mockResolvedValueOnce(failure(500))
            .mockResolvedValueOnce(page(['b'], null))
        const { list } = setup()
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(1)
        })
        await list.loadMore()
        expect(list.items.value).toEqual([{ id: 'a' }])
        expect(list.error.value).not.toBeNull()
        expect(list.hasMore.value).toBe(true)
        await list.loadMore()
        expect(list.items.value).toEqual([{ id: 'a' }, { id: 'b' }])
        expect(list.error.value).toBeNull()
    })

    it('cannot cancel a quiet refresh with a stale cursor and uses the new cursor afterwards', async () => {
        const fresh = defer<unknown>()
        callApi
            .mockResolvedValueOnce(page(['deleted'], 'old'))
            .mockReturnValueOnce(fresh.promise)
            .mockResolvedValueOnce(page(['older'], null))
        const { list } = setup(undefined, { immediate: false })
        await list.reload()
        const reading = list.reload({ quiet: true })
        expect(list.loading.value).toBe(false)
        await list.loadMore()
        expect(callApi).toHaveBeenCalledTimes(2)
        fresh.resolve(page(['new'], 'fresh'))
        await reading
        await list.loadMore()
        expect(callApi.mock.calls[2]?.[1]).toEqual({ query: { cursor: 'fresh' } })
        expect(list.items.value).toEqual([session('new'), session('older')])
    })

    it('sends one request for a double loadMore()', async () => {
        const next = defer<unknown>()
        callApi.mockResolvedValueOnce(page(['a'], 'c1')).mockReturnValueOnce(next.promise)
        const { list } = setup()
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(1)
        })
        const one = list.loadMore()
        const two = list.loadMore()
        next.resolve(page(['b'], null))
        await Promise.all([one, two])
        expect(callApi).toHaveBeenCalledTimes(2)
        expect(callApi.mock.calls[1]?.[1]).toMatchObject({ query: { cursor: 'c1' } })
    })

    it('reads the first page once more on invalid_cursor, without a loop', async () => {
        callApi
            .mockResolvedValueOnce(page(['a'], 'old'))
            .mockResolvedValueOnce(failure(400, 'invalid_cursor'))
            .mockResolvedValueOnce(page(['z'], null))
        const { list } = setup()
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(1)
        })
        await list.loadMore()
        await vi.waitFor(() => {
            expect(list.items.value).toEqual([{ id: 'z' }])
        })
        expect(callApi).toHaveBeenCalledTimes(3)
        expect(callApi.mock.calls[2]?.[1]).not.toHaveProperty('query.cursor')
    })

    it('drops an answer to loadMore() started before a reload', async () => {
        const late = defer<unknown>()
        callApi
            .mockResolvedValueOnce(page(['a'], 'c1'))
            .mockReturnValueOnce(late.promise)
            .mockResolvedValueOnce(page(['fresh'], null))
        const { list } = setup()
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(1)
        })
        const more = list.loadMore()
        await list.reload({ quiet: true })
        late.resolve(page(['stale'], 'c2'))
        await more
        expect(list.items.value).toEqual([{ id: 'fresh' }])
        expect(list.nextCursor.value).toBeNull()
        expect(list.loadingMore.value).toBe(false)
    })

    it('aborts the request when enabled turns false and shows no error', async () => {
        const first = defer<unknown>()
        callApi.mockReturnValueOnce(first.promise)
        const on = ref(true)
        const { list } = setup(() => ({}), { enabled: on })
        const signal = (callApi.mock.calls[0]?.[2] as { signal: AbortSignal }).signal
        on.value = false
        await nextTick()
        expect(signal.aborted).toBe(true)
        expect(list.loading.value).toBe(false)
        first.resolve(failure(0))
        await first.promise
        expect(list.error.value).toBeNull()
    })

    it('aborts the request when its scope stops', () => {
        callApi.mockReturnValueOnce(defer<unknown>().promise)
        const { scope } = setup()
        const signal = (callApi.mock.calls[0]?.[2] as { signal: AbortSignal }).signal
        scope.stop()
        expect(signal.aborted).toBe(true)
    })

    it('keeps a field only the first page carries when a later page gives null there', async () => {
        callApi
            .mockResolvedValueOnce(page(['a'], 'c1', { current: { id: 'me' }, total: 5 }))
            .mockResolvedValueOnce(page(['b'], null, { current: null, total: 6 }))
        const { list } = setup(() => ({}), { firstPageExtras: ['current'] } as never)
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(1)
        })
        await list.loadMore()
        expect(list.extras.value).toEqual({ current: { id: 'me' }, total: 6 })
    })

    it('takes null from a later page for a field the first page does not own', async () => {
        callApi
            .mockResolvedValueOnce(page(['a'], 'c1', { total: 5 }))
            .mockResolvedValueOnce(page(['b'], null, { total: null }))
        const { list } = setup()
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(1)
        })
        await list.loadMore()
        expect(list.extras.value).toEqual({ total: null })
    })

    it('clears the extras of the old selection when the first page of a new one arrives', async () => {
        callApi
            .mockResolvedValueOnce(page(['a'], null, { current: { id: 'me' } }))
            .mockResolvedValueOnce(page(['b'], null))
        const filter = ref('a')
        const { list } = setup(() => ({ query: { q: filter.value } as never }))
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(1)
        })
        filter.value = 'b'
        await vi.waitFor(() => {
            expect(list.items.value).toEqual([{ id: 'b' }])
        })
        expect(list.extras.value).toEqual({})
    })

    it('shows a row once when the next page repeats it', async () => {
        callApi
            .mockResolvedValueOnce(page(['a', 'b'], 'c1'))
            .mockResolvedValueOnce(page(['b', 'c'], null))
        const { list } = setup()
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(2)
        })
        await list.loadMore()
        expect(list.items.value.map((s) => (s as { id: string }).id)).toEqual(['a', 'b', 'c'])
    })

    it('keeps "show more" after an empty page that carries a cursor', async () => {
        callApi.mockResolvedValueOnce(page(['a'], 'c1')).mockResolvedValueOnce(page([], 'c2'))
        const { list } = setup()
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(1)
        })
        await list.loadMore()
        expect(list.items.value).toHaveLength(1)
        expect(list.hasMore.value).toBe(true)
    })

    it('does not read until enabled when immediate is false', async () => {
        const { list } = setup(() => ({}), { immediate: false })
        expect(callApi).not.toHaveBeenCalled()
        callApi.mockResolvedValueOnce(page(['a'], null))
        await list.reload()
        expect(list.items.value).toHaveLength(1)
    })

    it('clears the error of the last read when the next one starts', async () => {
        callApi.mockResolvedValueOnce(page(['a'], 'c1')).mockResolvedValueOnce(failure(500))
        const next = defer<unknown>()
        callApi.mockReturnValueOnce(next.promise)
        const { list } = setup()
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(1)
        })
        await list.loadMore()
        expect(list.error.value).not.toBeNull()
        const again = list.loadMore()
        expect(list.error.value).toBeNull()
        next.resolve(page(['b'], null))
        await again
    })

    it('shows nothing and drops the answer in flight after reset()', async () => {
        const late = defer<unknown>()
        callApi.mockResolvedValueOnce(page(['a'], 'c1')).mockReturnValueOnce(late.promise)
        const { list } = setup()
        await vi.waitFor(() => {
            expect(list.items.value).toHaveLength(1)
        })
        const more = list.loadMore()
        list.reset()
        late.resolve(page(['stale'], null))
        await more
        expect(list.items.value).toEqual([])
        expect(list.hasMore.value).toBe(false)
        expect(list.loadingMore.value).toBe(false)
        expect(list.loaded.value).toBe(false)
    })
})

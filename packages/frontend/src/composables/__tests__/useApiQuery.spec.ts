// @vitest-environment node
import { effectScope, nextTick, ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adminContracts } from 'shared/contracts'

const callApi = vi.hoisted(() => vi.fn())
vi.mock('@/utils/api-client', () => ({ callApi }))

const { useApiQuery } = await import('../useApiQuery')

const ok = (user: unknown) => ({ data: { status: 'success', user }, error: null })
const failure = (transportCode: number, reason?: string) => ({
    data: { status: 'error', code: 'internal', message: 'Down', ...(reason ? { reason } : {}) },
    error: { message: 'Down', transportCode },
})

const defer = <T>() => {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((r) => {
        resolve = r
    })
    return { promise, resolve }
}

const contract = adminContracts.onlineUser
const setup = (id: { value: string }, options: Parameters<typeof useApiQuery>[2] = {}) => {
    const scope = effectScope()
    const query = scope.run(() =>
        useApiQuery(contract, () => ({ params: { id: id.value } }), options),
    )
    if (query === undefined) throw new Error('no query')
    return { query: query as unknown as ReturnType<typeof useApiQuery>, scope }
}

describe('useApiQuery', () => {
    beforeEach(() => callApi.mockReset())

    it('reads at once and keeps the answer', async () => {
        callApi.mockResolvedValueOnce(ok({ id: '7' }))
        const { query } = setup(ref('7'))
        expect(query.loading.value).toBe(true)
        await vi.waitFor(() => {
            expect(query.data.value).toMatchObject({ user: { id: '7' } })
        })
        expect(query.loading.value).toBe(false)
        expect(callApi.mock.calls[0]?.[1]).toEqual({ params: { id: '7' } })
    })

    it('aborts the old read and drops its answer when the input changes', async () => {
        const first = defer<unknown>()
        callApi.mockReturnValueOnce(first.promise).mockResolvedValueOnce(ok({ id: '8' }))
        const id = ref('7')
        const { query } = setup(id)
        const signal = (callApi.mock.calls[0]?.[2] as { signal: AbortSignal }).signal
        id.value = '8'
        await nextTick()
        await vi.waitFor(() => {
            expect(query.data.value).toMatchObject({ user: { id: '8' } })
        })
        expect(signal.aborted).toBe(true)
        first.resolve(ok({ id: '7' }))
        await first.promise
        expect(query.data.value).toMatchObject({ user: { id: '8' } })
    })

    it('sets a structured error and leaves no answer of the old input on a failed new read', async () => {
        callApi.mockResolvedValueOnce(ok({ id: '7' })).mockResolvedValueOnce(failure(503, 'busy'))
        const id = ref('7')
        const { query } = setup(id)
        await vi.waitFor(() => {
            expect(query.data.value).not.toBeNull()
        })
        id.value = '8'
        await vi.waitFor(() => {
            expect(query.error.value).not.toBeNull()
        })
        expect(query.error.value).toEqual({ message: 'Down', transportCode: 503, reason: 'busy' })
        expect(query.data.value).toBeNull()
    })

    it('keeps the answer when refresh() fails', async () => {
        callApi.mockResolvedValueOnce(ok({ id: '7' })).mockResolvedValueOnce(failure(500))
        const { query } = setup(ref('7'))
        await vi.waitFor(() => {
            expect(query.data.value).not.toBeNull()
        })
        await query.refresh()
        expect(query.data.value).toMatchObject({ user: { id: '7' } })
        expect(query.error.value).not.toBeNull()
    })

    it('reads nothing while disabled and aborts when it turns false', async () => {
        callApi.mockReturnValueOnce(defer<unknown>().promise)
        const on = ref(true)
        const { query } = setup(ref('7'), { enabled: on })
        const signal = (callApi.mock.calls[0]?.[2] as { signal: AbortSignal }).signal
        on.value = false
        await nextTick()
        expect(signal.aborted).toBe(true)
        expect(query.loading.value).toBe(false)
        expect(query.error.value).toBeNull()
    })

    it('shows no error for an aborted read when its scope stops', async () => {
        const first = defer<unknown>()
        callApi.mockReturnValueOnce(first.promise)
        const { query, scope } = setup(ref('7'))
        scope.stop()
        first.resolve({ data: null, error: { message: 'aborted', transportCode: 0 } })
        await first.promise
        expect(query.error.value).toBeNull()
        expect(query.loading.value).toBe(false)
    })
})

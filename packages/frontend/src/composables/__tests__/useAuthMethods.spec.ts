import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, watch } from 'vue'

// feat-351 (Р1): the phone capabilities of the backend, loaded once per page, closed until known.
const getAuthMethods = vi.hoisted(() => vi.fn())
vi.mock('@/utils/api', () => ({ authApi: { getAuthMethods } }))

const { useAuthMethods, resetAuthMethods, AUTH_METHODS_TIMEOUTS } =
    await import('../useAuthMethods')

interface Answer {
    data: unknown
    error: unknown
}
const ok = (phonePasswordLogin: boolean, phoneSms: boolean): Answer => ({
    data: { status: 'success', phonePasswordLogin, phoneSms },
    error: null,
})
const failure: Answer = { data: null, error: { transportCode: 500, message: 'boom' } }

/** A request that answers only when its signal aborts, like the transport does. */
const hanging = () =>
    getAuthMethods.mockImplementationOnce(
        (options: { signal: AbortSignal }) =>
            new Promise<Answer>((resolve) => {
                options.signal.addEventListener('abort', () => {
                    resolve({ data: null, error: { transportCode: 0, message: 'Request aborted' } })
                })
            }),
    )

const flush = async (): Promise<void> => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve()
    await nextTick()
}

beforeEach(() => {
    vi.useFakeTimers()
    getAuthMethods.mockReset()
    resetAuthMethods()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
    resetAuthMethods()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('useAuthMethods', () => {
    it('is closed while loading, then takes the answer', async () => {
        getAuthMethods.mockResolvedValueOnce(ok(true, true))
        const { methods, status } = useAuthMethods()
        expect(status.value).toBe('loading')
        expect(methods.value).toEqual({ phonePasswordLogin: false, phoneSms: false })

        await flush()

        expect(status.value).toBe('ready')
        expect(methods.value).toEqual({ phonePasswordLogin: true, phoneSms: true })
    })

    it('asks once for every caller', async () => {
        getAuthMethods.mockResolvedValue(ok(true, false))
        useAuthMethods()
        useAuthMethods()
        await flush()
        useAuthMethods()
        expect(getAuthMethods).toHaveBeenCalledTimes(1)
    })

    it('stays closed on an error', async () => {
        getAuthMethods.mockResolvedValueOnce(failure)
        const { methods, status } = useAuthMethods()
        await flush()
        expect(status.value).toBe('failed')
        expect(methods.value).toEqual({ phonePasswordLogin: false, phoneSms: false })
    })

    it('gives up on a request that never answers, then a retry updates a mounted screen', async () => {
        hanging()
        getAuthMethods.mockResolvedValueOnce(ok(true, true))
        const scope = effectScope()
        const seen: boolean[] = []
        scope.run(() => {
            const { methods } = useAuthMethods()
            watch(
                () => methods.value.phoneSms,
                (value) => {
                    seen.push(value)
                },
            )
        })

        await vi.advanceTimersByTimeAsync(AUTH_METHODS_TIMEOUTS.requestMs - 1)
        expect(useAuthMethods().status.value).toBe('loading')
        await vi.advanceTimersByTimeAsync(1)
        await flush()
        expect(useAuthMethods().status.value).toBe('failed')

        // No new call of the composable: the retry comes by itself.
        await vi.advanceTimersByTimeAsync(AUTH_METHODS_TIMEOUTS.retryMs)
        await flush()
        expect(getAuthMethods).toHaveBeenCalledTimes(2)
        expect(useAuthMethods().status.value).toBe('ready')
        expect(seen).toEqual([true])
        scope.stop()
    })

    it('retries on focus and on going online while it has failed', async () => {
        getAuthMethods.mockResolvedValue(failure)
        useAuthMethods()
        await flush()
        await vi.advanceTimersByTimeAsync(AUTH_METHODS_TIMEOUTS.retryMs)
        await flush()
        expect(getAuthMethods).toHaveBeenCalledTimes(2)

        window.dispatchEvent(new Event('focus'))
        await flush()
        expect(getAuthMethods).toHaveBeenCalledTimes(3)

        getAuthMethods.mockResolvedValue(ok(false, false))
        window.dispatchEvent(new Event('online'))
        await flush()
        expect(getAuthMethods).toHaveBeenCalledTimes(4)
        expect(useAuthMethods().status.value).toBe('ready')

        // Known now: no more requests.
        window.dispatchEvent(new Event('focus'))
        await flush()
        expect(getAuthMethods).toHaveBeenCalledTimes(4)
    })

    it('whenSettled resolves with the answer', async () => {
        getAuthMethods.mockResolvedValueOnce(ok(true, true))
        let settled = false
        void useAuthMethods()
            .whenSettled(1500)
            .then(() => {
                settled = true
            })
        await flush()
        expect(settled).toBe(true)
    })

    it('whenSettled resolves at the end of its window without changing the state', async () => {
        hanging()
        const { status, whenSettled } = useAuthMethods()
        let settled = false
        void whenSettled(1500).then(() => {
            settled = true
        })

        await vi.advanceTimersByTimeAsync(1499)
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        expect(settled).toBe(true)
        expect(status.value).toBe('loading')
    })

    it('whenSettled is immediate once the state is known', async () => {
        getAuthMethods.mockResolvedValueOnce(failure)
        const { whenSettled } = useAuthMethods()
        await flush()
        let settled = false
        void whenSettled(1500).then(() => {
            settled = true
        })
        await flush()
        expect(settled).toBe(true)
    })
})

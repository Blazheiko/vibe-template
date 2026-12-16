import { reactive } from 'vue'

// A read a store keeps for a while: the push subscriptions (60 s) and the support history (30 s).
// One read in flight whatever the callers, the answer kept for a window, a read forced at once
// (which aborts the one in flight), a read marked stale, and a reset that aborts and forgets.
// A screen's list or form uses `usePagedList` / `useApiForm` instead (ADR 0010); this is for a
// store that several screens read through and that must not read twice.

export interface ResourceState {
    isLoaded: boolean
    isLoading: boolean
    loadedAt: number | null
    error: string | null
    pendingPromise: Promise<void> | null
    abortController: AbortController | null
    ttlMs: number
    isStale: boolean
}

interface LoadContext {
    signal: AbortSignal
    isAborted: () => boolean
}

const createAbortError = (): DOMException =>
    new DOMException('The operation was aborted.', 'AbortError')

export const isAbortError = (error: unknown): boolean =>
    error instanceof DOMException
        ? error.name === 'AbortError'
        : error instanceof Error && error.name === 'AbortError'

const errorMessage = (error: unknown): string =>
    error instanceof Error && error.message.trim().length > 0
        ? error.message
        : 'Failed to load resource'

export function createResource(ttlMs = 30_000) {
    const getInitialState = (): ResourceState => ({
        isLoaded: false,
        isLoading: false,
        loadedAt: null,
        error: null,
        pendingPromise: null,
        abortController: null,
        ttlMs,
        isStale: false,
    })

    const state = reactive<ResourceState>(getInitialState())

    const isFresh = (): boolean =>
        state.isLoaded &&
        !state.isStale &&
        state.loadedAt !== null &&
        Date.now() - state.loadedAt < state.ttlMs

    const markStale = (): void => {
        state.isStale = true
    }

    const reset = (): void => {
        state.abortController?.abort()
        Object.assign(state, getInitialState())
    }

    /**
     * Reads with `loader` unless the answer is still fresh or a read is in flight (callers share
     * it). `force` reads at once and aborts the read in flight.
     */
    const ensureLoaded = async (
        loader: (context: LoadContext) => Promise<void>,
        { force = false }: { force?: boolean } = {},
    ): Promise<void> => {
        if (!force && isFresh()) return
        if (!force && state.pendingPromise !== null) {
            await state.pendingPromise
            return
        }
        if (force && state.pendingPromise !== null) state.abortController?.abort()

        const abortController = new AbortController()
        state.abortController = abortController
        state.isLoading = true
        state.error = null

        // Widened: TypeScript would keep it narrowed to null inside the async closure.
        let request = null as Promise<void> | null
        request = (async () => {
            try {
                await loader({
                    signal: abortController.signal,
                    isAborted: () => abortController.signal.aborted,
                })
                if (abortController.signal.aborted) throw createAbortError()
                state.isLoaded = true
                state.isStale = false
                state.loadedAt = Date.now()
            } catch (error) {
                if (!isAbortError(error)) state.error = errorMessage(error)
                throw error
            } finally {
                if (request !== null && state.pendingPromise === request) {
                    state.pendingPromise = null
                }
                if (state.abortController === abortController) {
                    state.abortController = null
                    state.isLoading = false
                }
            }
        })()

        state.pendingPromise = request
        await request
    }

    return { state, ensureLoaded, markStale, reset }
}

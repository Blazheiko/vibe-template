import { getCurrentScope, onScopeDispose, shallowRef, toValue, watch } from 'vue'
import type { MaybeRefOrGetter, ShallowRef } from 'vue'
import type { AnyContract, ResponseOf } from 'shared/contracts'

import { callApi, type CallInput, type InputArgs } from '@/utils/api-client'
import type { ApiResponse } from '@/utils/api-error'
import {
    getErrorReason,
    getResponseMessage,
    getTransportCode,
    hasResponseError,
} from '@/utils/response-normalizer'

/**
 * The data layer of a screen (docs/adr/0010-frontend-data-layer.md): `useApiQuery` reads one
 * contract route and keeps the answer; `usePagedList` (usePagedList.ts) reads a cursor list.
 * Both sit on `callApi`, so the contract names the method, the path and every type, and
 * both keep the same promises: one request in flight per call site, a stale answer changes
 * nothing, an aborted request shows no error.
 */

/** A route's success answer: the response of the contract without its error variant. */
export type SuccessOf<R> = Exclude<R, { status: 'error' }>

/** Why a read failed, as the screen can tell it apart (e.g. 503 from a plain failure). */
export interface QueryError {
    message: string
    /** The HTTP status; 0 when the request got no answer. */
    transportCode: number
    /** The machine-readable `reason` of an error answer, if the server gave one. */
    reason: string | undefined
}

export const DEFAULT_QUERY_ERROR = 'Failed to load'

/** Whether an answer is the route's success (no transport error, no error body). */
export const isSuccessAnswer = <T>(
    response: ApiResponse<T>,
): response is ApiResponse<T> & {
    data: T
    error: null
} => response.error === null && response.data !== null && !hasResponseError(response.data)

export const toQueryError = (
    response: ApiResponse<unknown>,
    fallbackMessage = DEFAULT_QUERY_ERROR,
): QueryError => ({
    message: getResponseMessage(response.data, response.error?.message ?? fallbackMessage),
    transportCode: response.error?.transportCode ?? getTransportCode(response.data, undefined) ?? 0,
    reason: getErrorReason(response.data),
})

/** The one request a call site may have in flight: a new one cancels the older. */
export interface RequestSlot {
    /** Cancels what is in flight and starts a request; its `isCurrent` turns false when a newer one starts or it is cancelled. */
    begin: () => { signal: AbortSignal; isCurrent: () => boolean }
    cancel: () => void
}

export const createRequestSlot = (): RequestSlot => {
    let generation = 0
    let controller: AbortController | null = null
    return {
        begin() {
            controller?.abort()
            const mine = ++generation
            const own = new AbortController()
            controller = own
            return {
                signal: own.signal,
                isCurrent: () => mine === generation && !own.signal.aborted,
            }
        },
        cancel() {
            controller?.abort()
            controller = null
            generation += 1
        },
    }
}

export type HttpContract = AnyContract & { readonly kind?: 'json' | 'multipart' }

/** Match callApi's required arguments, allowing a getter or ref for reactive reads. */
export type ReadArgs<C, Options, Input = CallInput<C>> = InputArgs<
    C,
    [options?: Options],
    MaybeRefOrGetter<Input>
>

type Untyped = (
    contract: AnyContract,
    input: unknown,
    options: { signal: AbortSignal },
) => Promise<ApiResponse<unknown>>

/**
 * `callApi` for a contract known only as a type parameter. The cast is the single place where
 * the generic input meets the overloads of `callApi`; callers hold the typed input.
 */
export const callContract = <C extends HttpContract>(
    contract: C,
    input: unknown,
    signal: AbortSignal,
): Promise<ApiResponse<ResponseOf<C>>> =>
    // eslint-disable-next-line local/no-brand-cast -- the one place a generic contract meets the overloads of callApi
    (callApi as unknown as Untyped)(contract, input, { signal }) as Promise<
        ApiResponse<ResponseOf<C>>
    >

export interface UseApiQueryOptions {
    /** Reads while true; turning false cancels what is in flight. Default: always. */
    enabled?: MaybeRefOrGetter<boolean>
    /** Reads at once (and again whenever `input` or `enabled` changes). Default: true. */
    immediate?: boolean
    /** The message when the answer carries none. */
    fallbackMessage?: string
}

export interface UseApiQueryReturn<C extends AnyContract> {
    data: ShallowRef<SuccessOf<ResponseOf<C>> | null>
    error: ShallowRef<QueryError | null>
    loading: ShallowRef<boolean>
    /** Reads again; the answer on screen stays until the new one arrives, and stays on a failure. */
    refresh: () => Promise<void>
}

/**
 * Reads a contract route and keeps the answer.
 *
 *     const { data, error, loading, refresh } = useApiQuery(adminContracts.onlineUser, () => ({
 *         params: { id: userId.value },
 *     }))
 *
 * A change of `input` reads again: the old request is aborted, and a failure of the new read
 * leaves no answer of the old input on screen. `refresh()` is the quiet read: a failure keeps
 * the answer shown.
 */
export function useApiQuery<C extends HttpContract>(
    contract: C,
    ...[input, options = {}]: ReadArgs<C, UseApiQueryOptions>
): UseApiQueryReturn<C> {
    const data = shallowRef<SuccessOf<ResponseOf<C>> | null>(null)
    const error = shallowRef<QueryError | null>(null)
    const loading = shallowRef(false)
    const slot = createRequestSlot()
    const enabled = (): boolean => toValue(options.enabled) ?? true

    const read = async (quiet: boolean): Promise<void> => {
        if (!enabled()) return
        const request = slot.begin()
        loading.value = true
        const response = await callContract(contract, toValue(input), request.signal)
        if (!request.isCurrent()) return
        loading.value = false
        if (isSuccessAnswer(response)) {
            data.value = response.data as SuccessOf<ResponseOf<C>>
            error.value = null
            return
        }
        if (!quiet) data.value = null
        error.value = toQueryError(response, options.fallbackMessage)
    }

    const stop = (): void => {
        slot.cancel()
        loading.value = false
    }

    watch(
        () => [toValue(input), enabled()] as const,
        ([, on]) => {
            if (on) void read(false)
            else stop()
        },
        { deep: true, immediate: options.immediate ?? true },
    )

    if (getCurrentScope() !== undefined) onScopeDispose(stop)

    return { data, error, loading, refresh: () => read(true) }
}

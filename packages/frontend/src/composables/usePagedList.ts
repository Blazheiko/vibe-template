import { computed, getCurrentScope, onScopeDispose, shallowRef, toValue, watch } from 'vue'
import type { ComputedRef, MaybeRefOrGetter, ShallowRef } from 'vue'
import type { AnyContract, QueryOf, ResponseOf, RouteContract } from 'shared/contracts'

import type { CallInput } from '@/utils/api-client'
import { isInvalidCursor } from '@/utils/cursor-page'
import {
    callContract,
    createRequestSlot,
    isSuccessAnswer,
    toQueryError,
    type QueryError,
    type ReadArgs,
    type SuccessOf,
} from './useApiQuery'

/**
 * A cursor list of a contract route (`{ items, nextCursor }` and the list's own fields), with
 * "show more". The behaviour, event by event (each line has a test in usePagedList.spec.ts):
 *
 * | Event                              | What happens                                          |
 * | ---------------------------------- | ----------------------------------------------------- |
 * | first read                         | `loading`                                             |
 * | `input` changes                    | the request in flight is aborted, a new first page    |
 * | the first page fails (not quiet)   | the items of the old selection are cleared            |
 * | `reload()`                         | the list stays until the answer                       |
 * | `reload({ quiet: true })` fails    | the list stays, the error is set                      |
 * | `loadMore()` fails                 | the list and the cursor stay: it can be tried again   |
 * | `loadMore()` while one is in flight| one request                                           |
 * | `loadMore()` during a quiet reload    | ignored until the first page settles                  |
 * | `invalid_cursor`                   | the first page once more, no loop                     |
 * | aborted or stale answer            | no state changes, no error                            |
 * | `enabled` turns false              | the request in flight is aborted                      |
 * | a new selection                    | the `extras` of the old one are cleared               |
 * | a next page repeats a row          | the row is shown once (by its `id`)                   |
 * | a read starts                      | the error of the last one is cleared                  |
 * | `reset()`                          | in-flight request aborted, nothing shown              |
 */

type ListContract = RouteContract<
    'get',
    string,
    undefined,
    { cursor?: string },
    { items: readonly unknown[]; nextCursor: string | null } | { status: 'error' }
>

type PageOf<C extends AnyContract> = SuccessOf<ResponseOf<C>>
type ItemOf<C extends AnyContract> = PageOf<C> extends { items: readonly (infer I)[] } ? I : never
/** What a page carries besides `status`, `items` and `nextCursor` (`total`, `unreadCount`, `current`). */
export type ExtrasOf<C extends AnyContract> = Omit<PageOf<C>, 'status' | 'items' | 'nextCursor'>

/** The input of a list: its path parameters and its query without `cursor`, which the list owns. */
export type ListInput<C extends AnyContract> = {
    [K in keyof CallInput<C>]: K extends 'query'
        ? Omit<NonNullable<QueryOf<C>>, 'cursor'> & { cursor?: never }
        : CallInput<C>[K]
}

export interface UsePagedListOptions<C extends AnyContract> {
    enabled?: MaybeRefOrGetter<boolean>
    /** Reads at once (and again whenever `input` or `enabled` changes). Default: true. */
    immediate?: boolean
    fallbackMessage?: string
    /**
     * The fields of `extras` only the first page carries (`current` of the sessions): a later page
     * with `null` or no value there keeps what the first page gave. The other fields are replaced by
     * every page.
     */
    firstPageExtras?: readonly (keyof ExtrasOf<C>)[]
}

export interface UsePagedListReturn<C extends AnyContract> {
    items: ShallowRef<readonly ItemOf<C>[]>
    extras: ShallowRef<ExtrasOf<C> | null>
    nextCursor: ShallowRef<string | null>
    /** More pages follow while the server hands out a cursor, even after an empty page. */
    hasMore: ComputedRef<boolean>
    /** A first page is being read. */
    loading: ShallowRef<boolean>
    loadingMore: ShallowRef<boolean>
    /** A page was read since the selection last changed. */
    loaded: ShallowRef<boolean>
    error: ShallowRef<QueryError | null>
    reload: (options?: { quiet?: boolean }) => Promise<void>
    loadMore: () => Promise<void>
    /** Aborts what is in flight and shows nothing: no items, no extras, no cursor, no error. */
    reset: () => void
}

const keyOf = (item: unknown): string | undefined => {
    if (typeof item !== 'object' || item === null || !('id' in item)) return undefined
    const id = item.id
    return typeof id === 'string' || typeof id === 'number' ? String(id) : undefined
}

const withoutDuplicates = <T>(shown: readonly T[], page: readonly T[]): T[] => {
    const seen = new Set<string>()
    for (const item of shown) {
        const key = keyOf(item)
        if (key !== undefined) seen.add(key)
    }
    return page.filter((item) => {
        const key = keyOf(item)
        if (key === undefined) return true
        if (seen.has(key)) return false
        seen.add(key)
        return true
    })
}

const PAGE_CORE: ReadonlySet<string> = new Set(['status', 'items', 'nextCursor'])

const extrasOf = (page: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(page).filter(([name]) => !PAGE_CORE.has(name)))

/**
 * Reads a cursor list of a contract route.
 *
 *     const users = usePagedList(adminContracts.users, () => ({
 *         query: { limit: 100, userId: filters.value.userId },
 *     }))
 *
 * `input` carries no `cursor`: the list sends the `nextCursor` of the last page by itself.
 */
export function usePagedList<C extends ListContract>(
    contract: C,
    ...[input, options = {}]: ReadArgs<C, UsePagedListOptions<C>, ListInput<C>>
): UsePagedListReturn<C> {
    const items = shallowRef<readonly ItemOf<C>[]>([])
    const extras = shallowRef<ExtrasOf<C> | null>(null)
    const nextCursor = shallowRef<string | null>(null)
    const loading = shallowRef(false)
    const loadingMore = shallowRef(false)
    const loaded = shallowRef(false)
    const error = shallowRef<QueryError | null>(null)
    const slot = createRequestSlot()
    // A quiet refresh keeps the rows visible, but their cursor must not supersede it.
    let readingFirst = false
    const enabled = (): boolean => toValue(options.enabled) ?? true
    const firstPageOnly = new Set<PropertyKey>(options.firstPageExtras ?? [])

    const clear = (): void => {
        items.value = []
        extras.value = null
        nextCursor.value = null
        loaded.value = false
    }

    const withCursor = (cursor: string | null): unknown => {
        const base: { query?: object } = toValue(input) ?? {}
        if (cursor === null) return base
        return { ...base, query: { ...base.query, cursor } }
    }

    const reload = async ({ quiet = false }: { quiet?: boolean } = {}): Promise<void> => {
        if (!enabled()) return
        const request = slot.begin()
        loadingMore.value = false
        readingFirst = true
        loading.value = !quiet
        error.value = null
        const response = await callContract(contract, withCursor(null), request.signal)
        if (!request.isCurrent()) return
        readingFirst = false
        loading.value = false
        if (isSuccessAnswer(response)) {
            const page = response.data as PageOf<C> & {
                items: ItemOf<C>[]
                nextCursor: string | null
            }
            items.value = withoutDuplicates([], page.items)
            extras.value = extrasOf(page) as ExtrasOf<C>
            nextCursor.value = page.nextCursor
            loaded.value = true
            error.value = null
            return
        }
        // A failed quiet read keeps what is shown; a failed read of a new selection shows nothing
        // of the old one.
        if (!quiet) clear()
        error.value = toQueryError(response, options.fallbackMessage)
    }

    const loadMore = async (): Promise<void> => {
        const cursor = nextCursor.value
        if (cursor === null || readingFirst || loadingMore.value || !enabled()) return
        const request = slot.begin()
        loadingMore.value = true
        error.value = null
        const response = await callContract(contract, withCursor(cursor), request.signal)
        if (!request.isCurrent()) return
        loadingMore.value = false
        // A cursor the server no longer reads (a release in between): the first page again.
        if (isInvalidCursor(response)) {
            void reload()
            return
        }
        if (isSuccessAnswer(response)) {
            const page = response.data as PageOf<C> & {
                items: ItemOf<C>[]
                nextCursor: string | null
            }
            items.value = [...items.value, ...withoutDuplicates(items.value, page.items)]
            const next = extrasOf(page)
            const merged: Record<string, unknown> = { ...(extras.value ?? {}), ...next }
            for (const name of firstPageOnly) {
                const value = next[name as string]
                if (value === null || value === undefined) {
                    merged[name as string] = (extras.value as Record<string, unknown> | null)?.[
                        name as string
                    ]
                }
            }
            extras.value = merged as ExtrasOf<C>
            nextCursor.value = page.nextCursor
            error.value = null
            return
        }
        error.value = toQueryError(response, options.fallbackMessage)
    }

    const stop = (): void => {
        slot.cancel()
        readingFirst = false
        loading.value = false
        loadingMore.value = false
    }

    const reset = (): void => {
        stop()
        clear()
        error.value = null
    }

    watch(
        () => [toValue(input), enabled()] as const,
        ([, on]) => {
            if (on) void reload()
            else stop()
        },
        { deep: true, immediate: options.immediate ?? true },
    )

    if (getCurrentScope() !== undefined) onScopeDispose(stop)

    return {
        items,
        extras,
        nextCursor,
        hasMore: computed(() => nextCursor.value !== null),
        loading,
        loadingMore,
        loaded,
        error,
        reload,
        loadMore,
        reset,
    }
}

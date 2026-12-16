import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { accountContracts } from 'shared/contracts'
import { accountApi } from '@/utils/api'
import { usePagedList } from '@/composables/usePagedList'
import { useEventBus } from '@/utils/event-bus'
import { useWebSocketConnection } from '@/composables/useWebSocketConnection'

/**
 * The active sessions of the account page: the current one apart, pages of the
 * others with "show more", ending one or all others. The list is read again on
 * `user_sessions_changed` (a sign-in, an ended session, a socket opened or closed) and on every
 * `ws_ready`, since the event bus does not replay; events close together are read once (300 ms).
 */

export type SessionsError = 'load' | 'unavailable' | null
export type SessionsNotice =
    'ended' | 'endedOthers' | 'endedOthersSignIn' | 'errorEnd' | 'tryAgain' | null

export const REFRESH_COALESCE_MS = 300

export function useActiveSessions(options: { coalesceMs?: number } = {}) {
    const eventBus = useEventBus()
    const { websocketOpen, suspendReconnect, resumeReconnect } = useWebSocketConnection()

    // `current` comes with the first page only, so the list keeps it across "show more"; an
    // empty page with a cursor keeps "show more"; a cursor the server no longer reads reads the
    // first page again (usePagedList).
    const list = usePagedList(accountContracts.listSessions, undefined, {
        immediate: false,
        firstPageExtras: ['current'],
    })
    const current = computed(() => list.extras.value?.current ?? null)
    const others = computed(() => list.items.value.filter((s) => s.id !== current.value?.id))
    const { nextCursor, loading, loadingMore, loaded } = list
    const notice = ref<SessionsNotice>(null)
    /** Sessions whose "end" is in flight: their button is disabled. */
    const ending = ref<ReadonlySet<string>>(new Set())
    const endingOthers = ref(false)

    // 503 is "unavailable"; any other failure is "could not load".
    const error = computed<SessionsError>(() => {
        const failure = list.error.value
        if (failure === null) return null
        return failure.transportCode === 503 ? 'unavailable' : 'load'
    })

    /** The first page: with the list on screen it is read quietly and stays until the answer. */
    const load = (): Promise<void> => list.reload({ quiet: loaded.value })
    const loadMore = list.loadMore

    let refreshTimer: ReturnType<typeof setTimeout> | undefined
    const refreshSoon = (): void => {
        if (refreshTimer !== undefined) clearTimeout(refreshTimer)
        refreshTimer = setTimeout(() => {
            refreshTimer = undefined
            void load()
        }, options.coalesceMs ?? REFRESH_COALESCE_MS)
    }

    const setEnding = (id: string, on: boolean): void => {
        const next = new Set(ending.value)
        if (on) next.add(id)
        else next.delete(id)
        ending.value = next
    }

    /** Ends another session. A 404 means it is gone already: done all the same. */
    const revoke = async (id: string): Promise<boolean> => {
        if (ending.value.has(id)) return false
        setEnding(id, true)
        notice.value = null
        try {
            const { data, error: failure } = await accountApi.revokeSession(id)
            const gone = failure?.transportCode === 404
            if (!gone && (failure !== null || data?.status !== 'success')) {
                notice.value = failure?.clientCode === 'session_renewed' ? 'tryAgain' : 'errorEnd'
                return false
            }
            list.items.value = list.items.value.filter((s) => s.id !== id)
            notice.value = 'ended'
            return true
        } finally {
            setEnding(id, false)
        }
    }

    /**
     * Ends every other session. This session is renewed: the CSRF token is replaced by the API
     * layer and the socket by a new one, as after a password change. Without a renewal the user
     * signs in again.
     */
    const revokeOthers = async (): Promise<boolean> => {
        if (endingOthers.value) return false
        endingOthers.value = true
        notice.value = null
        // The answer brings the renewed session; a token refresh started meanwhile by a closed
        // socket would go out with the old cookie and sign the user out.
        suspendReconnect()
        try {
            const { data, error: failure } = await accountApi.revokeOtherSessions()
            if (failure !== null || data?.status !== 'success') {
                notice.value = failure?.clientCode === 'session_renewed' ? 'tryAgain' : 'errorEnd'
                return false
            }
            if (data.sessionRenewed) {
                websocketOpen(data.wsUrl, data.wsToken)
                list.items.value = []
                list.nextCursor.value = null
                notice.value = 'endedOthers'
                void load()
            } else {
                notice.value = 'endedOthersSignIn'
                // The session may be gone: the app reads it again and goes to the sign-in page.
                eventBus.emit('init_app')
            }
            return true
        } finally {
            resumeReconnect()
            endingOthers.value = false
        }
    }

    const onChanged = (): void => {
        refreshSoon()
    }

    onMounted(() => {
        eventBus.on('user_sessions_changed', onChanged)
        eventBus.on('ws_ready', onChanged)
        void load()
    })
    onBeforeUnmount(() => {
        eventBus.off('user_sessions_changed', onChanged)
        eventBus.off('ws_ready', onChanged)
        if (refreshTimer !== undefined) clearTimeout(refreshTimer)
        list.reset()
    })

    return {
        current,
        others,
        nextCursor,
        loading,
        loadingMore,
        loaded,
        error,
        notice,
        ending,
        endingOthers,
        load,
        loadMore,
        revoke,
        revokeOthers,
    }
}

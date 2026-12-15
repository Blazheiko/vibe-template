import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter, type LocationQuery } from 'vue-router'
import {
    AUDIT_ACTION_NAMES,
    AUDIT_GROUPS,
    AUDIT_TARGET_TYPES,
    auditActionsOfGroup,
    isAuditAction,
    isAuditGroup,
    isAuditTargetType,
    type AuditAction,
    type AuditGroup,
    type AuditTargetType,
} from 'shared/audit'
import type { AdminAuditEventsQueryInput } from 'shared/schemas'
import type { AuditEvent } from 'shared/responses'
import { adminAuditEventsApi } from '@/utils/api'
import { isInvalidCursor } from '@/utils/cursor-page'
import { getResponseMessage } from '@/utils/response-normalizer'
import { useUserStore } from '@/stores/user'

/** The filters of the audit log, as the form edits them and the query string keeps them. */
export interface AuditLogFilters {
    /** Every `action` of the URL: `?action=a&action=b` asks for both. */
    action: string[]
    group: string
    actorUserId: string
    targetUserId: string
    targetType: string
    targetId: string
    requestId: string
    from: string
    to: string
}

/**
 * The filters, the query string and the pages of AdminAuditLogView — what to show
 * under the user's rights, the first page and "load more", and the reloads a change of the
 * query or of audit.read asks for.
 *
 * @param onNewList runs whenever a new first page replaces the list (the view closes an opened row)
 */
export function useAuditLogQuery(onNewList: () => void) {
    const { t } = useI18n()
    const route = useRoute()
    const router = useRouter()

    // Without audit.read only the sign-in and session events of user accounts can
    // be read; the filters offer only those (the backend answers 403 to anything else).
    const ACCOUNT_GROUPS: readonly AuditGroup[] = ['sign-in', 'sessions']
    const userStore = useUserStore()
    const canReadAll = computed(() => userStore.can('audit.read'))
    const visibleGroups = computed<readonly AuditGroup[]>(() =>
        canReadAll.value ? AUDIT_GROUPS : ACCOUNT_GROUPS,
    )
    const visibleActions = computed<readonly AuditAction[]>(() =>
        canReadAll.value
            ? AUDIT_ACTION_NAMES
            : ACCOUNT_GROUPS.flatMap((group) => auditActionsOfGroup(group)),
    )
    const visibleTargetTypes = computed<readonly AuditTargetType[]>(() =>
        canReadAll.value ? AUDIT_TARGET_TYPES : ['user'],
    )

    // The audit log for admins. The filters live in the query string of the page, so
    // a reload, a link from the users or the knowledge base and the back button keep them.
    type Filters = AuditLogFilters

    /** The filters that take one value; `action` repeats. */
    const SINGLE_KEYS = [
        'group',
        'actorUserId',
        'targetUserId',
        'targetType',
        'targetId',
        'requestId',
        'from',
        'to',
    ] as const satisfies readonly Exclude<keyof Filters, 'action'>[]

    const emptyFilters = (): Filters => ({
        action: [],
        group: '',
        actorUserId: '',
        targetUserId: '',
        targetType: '',
        targetId: '',
        requestId: '',
        from: '',
        to: '',
    })

    const firstOf = (value: LocationQuery[string] | undefined): string => {
        const item = Array.isArray(value) ? value[0] : value
        return typeof item === 'string' ? item : ''
    }

    const KNOWN_ACTIONS: ReadonlySet<string> = new Set(AUDIT_ACTION_NAMES)

    const allOf = (value: LocationQuery[string] | undefined): string[] =>
        (Array.isArray(value) ? value : [value]).filter(
            (item): item is string => typeof item === 'string' && KNOWN_ACTIONS.has(item),
        )

    const filtersFromQuery = (query: LocationQuery): Filters => {
        const filters = emptyFilters()
        filters.action = allOf(query.action)
        for (const key of SINGLE_KEYS) filters[key] = firstOf(query[key])
        return filters
    }

    const form = ref<Filters>(filtersFromQuery(route.query))
    const items = ref<AuditEvent[]>([])
    const nextCursor = ref<string | null>(null)
    const loading = ref(false)
    const loadingMore = ref(false)
    const error = ref<string | null>(null)

    /** A `datetime-local` value (local time, no zone) as ISO 8601, or the ISO value as it is. */
    const toIso = (value: string): string | undefined => {
        if (value === '') return undefined
        const date = new Date(value)
        return Number.isNaN(date.getTime()) ? value : date.toISOString()
    }

    // A value outside the catalog (a hand-edited URL) is dropped, not cast and sent.
    const queryOf = (filters: Filters, cursor?: string): AdminAuditEventsQueryInput => {
        const actions = filters.action.filter(isAuditAction)
        const { group, targetType } = filters
        return {
            ...(actions.length > 0 && { action: actions }),
            ...(isAuditGroup(group) && { group }),
            ...(filters.actorUserId.trim() !== '' && { actorUserId: filters.actorUserId.trim() }),
            ...(filters.targetUserId.trim() !== '' && {
                targetUserId: filters.targetUserId.trim(),
            }),
            ...(isAuditTargetType(targetType) && { targetType }),
            ...(filters.targetId.trim() !== '' && { targetId: filters.targetId.trim() }),
            ...(filters.requestId.trim() !== '' && { requestId: filters.requestId.trim() }),
            ...(toIso(filters.from) !== undefined && { from: toIso(filters.from) }),
            ...(toIso(filters.to) !== undefined && { to: toIso(filters.to) }),
            ...(cursor !== undefined && { cursor }),
        }
    }

    // Every first page starts a new generation. An answer of an older one (a "Load
    // more" sent before the filters changed, a first page overtaken by the next) is dropped: it would
    // append events of the old filters to the new list and replace its cursor.
    let generation = 0

    async function load(reset: boolean): Promise<void> {
        // One "load more" at a time; a second one would ask for the same cursor and
        // append its page twice. A first page (reset) always goes: it starts a new generation.
        if (!reset && (loading.value || loadingMore.value)) return
        if (reset) {
            generation += 1
            loading.value = true
            loadingMore.value = false
        } else {
            loadingMore.value = true
        }
        const mine = generation
        error.value = null
        const filters = filtersFromQuery(route.query)
        const cursor = reset ? undefined : (nextCursor.value ?? undefined)
        const res = await adminAuditEventsApi.list(queryOf(filters, cursor))
        if (mine !== generation) return
        loading.value = false
        loadingMore.value = false
        // A cursor the server no longer reads (a release in between): the first page again.
        if (!reset && isInvalidCursor(res)) {
            void load(true)
            return
        }
        if (res.data?.status === 'success') {
            items.value = reset ? res.data.items : [...items.value, ...res.data.items]
            nextCursor.value = res.data.nextCursor
            return
        }
        // A failed next page keeps what is shown.
        if (reset) {
            items.value = []
            nextCursor.value = null
        }
        error.value = getResponseMessage(res.data, res.error?.message ?? t('auditLog.states.error'))
    }

    function apply(): void {
        const query: Record<string, string | string[]> = {}
        if (form.value.action.length > 0) query.action = [...form.value.action]
        for (const key of SINGLE_KEYS) {
            const value = form.value[key].trim()
            if (value !== '') query[key] = value
        }
        void router.replace({ query })
    }

    function reset(): void {
        form.value = emptyFilters()
        void router.replace({ query: {} })
    }

    watch(
        () => route.query,
        (query) => {
            form.value = filtersFromQuery(query)
            onNewList()
            void load(true)
        },
        { immediate: true },
    )

    /** The query without the filters the account scope refuses (a group, action or target type). */
    function accountScopeQuery(query: LocationQuery): LocationQuery {
        const allowedActions: ReadonlySet<string> = new Set(visibleActions.value)
        const next: LocationQuery = { ...query }
        const actions = allOf(query.action).filter((action) => allowedActions.has(action))
        if (actions.length > 0) next.action = actions
        else delete next.action
        const group = firstOf(query.group)
        if (!(isAuditGroup(group) && ACCOUNT_GROUPS.includes(group))) delete next.group
        if (firstOf(query.targetType) !== 'user') delete next.targetType
        return next
    }

    // A change of audit.read changes what the page may show. The events
    // read under the old rights go at once, an answer still in flight is dropped (a new generation),
    // and the first page is read again; after losing audit.read, with the filters the account scope
    // allows (the backend would refuse the others).
    watch(canReadAll, (all) => {
        generation += 1
        items.value = []
        nextCursor.value = null
        loading.value = false
        loadingMore.value = false
        onNewList()
        if (!all) {
            const query = accountScopeQuery(route.query)
            if (JSON.stringify(query) !== JSON.stringify(route.query)) {
                // The route watcher reads the first page.
                void router.replace({ query })
                return
            }
        }
        void load(true)
    })

    return {
        canReadAll,
        visibleGroups,
        visibleActions,
        visibleTargetTypes,
        form,
        items,
        nextCursor,
        loading,
        loadingMore,
        error,
        load,
        apply,
        reset,
    }
}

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
import { adminContracts } from 'shared/contracts'
import type { AdminAuditEventsQueryInput } from 'shared/schemas'
import { usePagedList } from '@/composables/usePagedList'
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

    /** A `datetime-local` value (local time, no zone) as ISO 8601, or the ISO value as it is. */
    const toIso = (value: string): string | undefined => {
        if (value === '') return undefined
        const date = new Date(value)
        return Number.isNaN(date.getTime()) ? value : date.toISOString()
    }

    // A value outside the catalog (a hand-edited URL) is dropped, not cast and sent.
    const queryOf = (filters: Filters): Omit<AdminAuditEventsQueryInput, 'cursor'> => {
        const actions = filters.action.filter(isAuditAction)
        const { group, targetType } = filters
        const from = toIso(filters.from)
        const to = toIso(filters.to)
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
            ...(from !== undefined && { from }),
            ...(to !== undefined && { to }),
        }
    }

    // The pages: the filters are the query string, so a change of the URL reads the first page
    // again, and the answer of an older read (a "Load more" sent before the filters changed) is
    // dropped instead of appending events of the old filters to the new list.
    const list = usePagedList(
        adminContracts.auditEvents,
        () => ({ query: queryOf(filtersFromQuery(route.query)) }),
        { fallbackMessage: t('auditLog.states.error') },
    )
    const error = computed(() => list.error.value?.message ?? null)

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

    // A change of audit.read changes what the page may show. The events read under the old rights
    // go at once, an answer still in flight is dropped, and the first page is read again; after
    // losing audit.read, with the filters the account scope allows (the backend would refuse the
    // others).
    watch(canReadAll, (all) => {
        list.reset()
        onNewList()
        if (!all) {
            const query = accountScopeQuery(route.query)
            if (JSON.stringify(query) !== JSON.stringify(route.query)) {
                // The change of the URL reads the first page.
                void router.replace({ query })
                return
            }
        }
        void list.reload()
    })

    return {
        canReadAll,
        visibleGroups,
        visibleActions,
        visibleTargetTypes,
        form,
        items: list.items,
        nextCursor: list.nextCursor,
        loading: list.loading,
        loadingMore: list.loadingMore,
        error,
        loadMore: list.loadMore,
        apply,
        reset,
    }
}

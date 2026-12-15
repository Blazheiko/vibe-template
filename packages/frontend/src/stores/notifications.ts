import { defineStore } from 'pinia'
import { toIsoDateTime, type Cursor } from 'shared/brand'
import { computed, onScopeDispose, ref, watch } from 'vue'
import type { NotificationItem } from 'shared'
import { NOTIFICATIONS_UNREAD_COUNT_CAP } from 'shared/notifications'
import { notificationsApi } from '@/utils/api'
import { isInvalidCursor } from '@/utils/cursor-page'
import { useEventBus } from '@/utils/event-bus'
import { useUserStore } from '@/stores/user'

/**
 * The notification center of the signed-in user.
 *
 * The server's count is the only truth: a WS signal carries no value, it asks to read again. Reads
 * close together are joined (`refreshSoon`), and a read asked for while one is in flight runs once
 * more after it (`dirty`), so the last read always starts after the last change. A late answer of
 * an older request is dropped (`seq`), and so is any answer for the previous account
 * (`generation`).
 */

export const NOTIFICATIONS_REFRESH_COALESCE_MS = 300
/** The first page of the history page. */
export const NOTIFICATIONS_FIRST_PAGE = 20
/**
 * How many pages after the first a read again fetches to close a gap above the loaded list (new
 * ones arrived while the history was left); beyond that the gap stays, marked, between the pages
 * read and the loaded tail, and is filled on demand.
 */
export const NOTIFICATIONS_GAP_PAGES = 5
/** The latest notifications the bell panel shows. */
export const NOTIFICATIONS_PANEL_SIZE = 10

/** Where a list is shown: the history page (with its filter and pages) or the bell panel. */
export type NotificationListView = 'page' | 'panel'

export type MarkReadOutcome =
    { kind: 'read'; link: string | null } | { kind: 'gone' } | { kind: 'error' }

const maxId = (items: readonly NotificationItem[]): string | null => {
    let best: bigint | null = null
    for (const item of items) {
        const id = BigInt(item.id)
        if (best === null || id > best) best = id
    }
    return best === null ? null : String(best)
}

/** The smallest id of a list, or null when it is empty. */
const minId = (items: readonly NotificationItem[]): string | null => {
    let best: bigint | null = null
    for (const item of items) {
        const id = BigInt(item.id)
        if (best === null || id < best) best = id
    }
    return best === null ? null : String(best)
}

/**
 * Pages read from the top: their items, newest first, and the cursor that goes on below them.
 * The cursor is opaque; it continues after the oldest item read, so that item's id stands for
 * its position wherever two cursors are compared.
 */
interface Head {
    items: readonly NotificationItem[]
    nextCursor: Cursor | null
}

/**
 * Notifications not loaded between two loaded segments of the
 * list. `next` is the cursor that reads into it from above, `at` the id it continues after; the
 * segment below it starts at `floor` (its newest id). There may be several, each with its own
 * cursor.
 */
export interface NotificationGap {
    next: Cursor
    at: string
    floor: string
}

/**
 * One row of the history list, in order: a notification, or the marker of a gap (one
 * list with stable keys, so a row keeps its DOM node when a gap appears above it and the browser's
 * scroll anchoring of the window keeps that row in place on Back; the router brings back only the
 * coordinate).
 */
export type NotificationRow =
    | { kind: 'item'; key: string; item: NotificationItem }
    | { kind: 'gap'; key: string; gap: NotificationGap }

/**
 * Whether the pages read from the top reach the loaded list: their oldest is at or below its
 * newest, so nothing lies between them. An empty list is never reached.
 */
const reaches = (loadedItems: readonly NotificationItem[], head: Head): boolean => {
    const top = maxId(loadedItems)
    if (top === null) return false
    return head.items.some((item) => BigInt(item.id) <= BigInt(top))
}

/**
 * The first page read again over a list already loaded. The new ones go on top,
 * the known ones take their new state, and the loaded tail below the range the first page covers
 * stays with its cursor, so a page returned to keeps its position. Within that range the first
 * page is the truth: a loaded item it no longer has (deleted, or read while only the unread are
 * listed) is dropped; so is a read one of the tail when only the unread are listed. A first page
 * that is the whole list (no `next`), or that does not reach the list (a gap, or the list is
 * empty), cannot be joined: null, the caller replaces the list. The head may be several pages: the
 * first one and those read after it to close a gap.
 */
const mergeHead = (
    loadedItems: readonly NotificationItem[],
    firstPage: Head,
    unreadOnly: boolean,
): NotificationItem[] | null => {
    if (firstPage.nextCursor === null) return null
    if (!reaches(loadedItems, firstPage)) return null
    // Ids grow with time and a page is newest first, so the range is everything from its oldest.
    // Not empty: it reaches the list.
    const floor = firstPage.items
        .map((item) => BigInt(item.id))
        .reduce((low, id) => (id < low ? id : low))
    const tail = loadedItems.filter(
        (item) => BigInt(item.id) < floor && !(unreadOnly && item.readAt !== null),
    )
    return [...firstPage.items, ...tail]
}

export const useNotificationsStore = defineStore('notifications', () => {
    const eventBus = useEventBus()
    const userStore = useUserStore()

    const unreadCount = ref(0)
    const items = ref<NotificationItem[]>([])
    const next = ref<Cursor | null>(null)
    /** The id `next` continues after (the oldest item of the page that gave it). */
    let nextAt: string | null = null
    const loaded = ref(false)
    const loadFailed = ref(false)
    const loadingMore = ref(false)
    /** The gaps of the list, newest first (by `floor`). */
    const gaps = ref<NotificationGap[]>([])
    const loadingGap = ref(false)
    /** The list with each gap's marker right above the first item at or below its floor. */
    const rows = computed((): NotificationRow[] => {
        const out: NotificationRow[] = []
        let g = 0
        const gapRow = (gap: NotificationGap): NotificationRow => ({
            kind: 'gap',
            key: `gap-${gap.floor}`,
            gap,
        })
        for (const item of items.value) {
            for (
                let gap = gaps.value[g];
                gap !== undefined && BigInt(item.id) <= BigInt(gap.floor);
                gap = gaps.value[++g]
            ) {
                out.push(gapRow(gap))
            }
            out.push({ kind: 'item', key: item.id, item })
        }
        for (const gap of gaps.value.slice(g)) out.push(gapRow(gap))
        return out
    })
    /** The bell panel: always the latest notifications, never filtered. */
    const panelItems = ref<NotificationItem[]>([])
    const panelLoaded = ref(false)
    const panelFailed = ref(false)
    /** How many pages and panels show their list now; each is read while above 0. */
    const pageOpen = ref(0)
    const panelOpen = ref(0)
    const unreadOnly = ref(false)

    const badge = computed(() =>
        unreadCount.value >= NOTIFICATIONS_UNREAD_COUNT_CAP ? '99+' : String(unreadCount.value),
    )

    let generation = 0
    let seq = 0
    let appliedSeq = 0
    let pageSeq = 0
    let panelSeq = 0
    let inFlight = false
    let dirty = false
    let timer: ReturnType<typeof setTimeout> | undefined

    /** Applies an answer only for this account and only when no newer one was applied. */
    const fresh = (mine: { generation: number; seq: number }): boolean => {
        if (mine.generation !== generation || mine.seq <= appliedSeq) return false
        appliedSeq = mine.seq
        return true
    }
    const ticket = () => ({ generation, seq: ++seq })
    const applyCount = (mine: { generation: number; seq: number }, value: number): void => {
        if (fresh(mine)) unreadCount.value = value
    }

    /**
     * The first page does not reach the loaded list: a full page of new ones (or more) arrived
     * while the history was left. The pages after it are read until one reaches the list, there
     * are no more, or NOTIFICATIONS_GAP_PAGES were read (the tail and the position in
     * it stay). Null when the read is dropped meanwhile (another account, a newer list) or fails.
     */
    const closeGap = async (
        mine: { generation: number; seq: number },
        firstPage: Head,
    ): Promise<Head | null> => {
        let head: Head = firstPage
        for (let page = 0; page < NOTIFICATIONS_GAP_PAGES; page++) {
            if (head.nextCursor === null || reaches(items.value, head)) break
            const response = await notificationsApi.list({
                unread: unreadOnly.value,
                cursor: head.nextCursor,
                limit: NOTIFICATIONS_FIRST_PAGE,
            })
            const { data, error } = response
            if (mine.generation !== generation || mine.seq <= pageSeq) return null
            if (isInvalidCursor(response)) {
                restartList()
                return null
            }
            if (error !== null || data?.status !== 'success') {
                loadFailed.value = true
                return null
            }
            const seen = new Set(head.items.map((item) => item.id))
            head = {
                items: [...head.items, ...data.items.filter((item) => !seen.has(item.id))],
                nextCursor: data.nextCursor,
            }
        }
        return head
    }

    const readPage = async (): Promise<void> => {
        const mine = ticket()
        const { data, error } = await notificationsApi.list({
            unread: unreadOnly.value,
            limit: NOTIFICATIONS_FIRST_PAGE,
        })
        if (mine.generation !== generation) return
        if (error !== null || data?.status !== 'success') {
            loadFailed.value = true
            return
        }
        applyCount(mine, data.unreadCount)
        if (mine.seq <= pageSeq) return
        const head = loaded.value ? await closeGap(mine, data) : data
        if (head === null) return
        pageSeq = mine.seq
        const merged = loaded.value ? mergeHead(items.value, head, unreadOnly.value) : null
        if (merged === null) {
            if (!keepLoadedBelow(head)) {
                items.value = [...head.items]
                next.value = head.nextCursor
                nextAt = minId(head.items)
                gaps.value = []
            }
        } else {
            items.value = merged
            // A gap the head went down past is closed; one it went into reads on below the head.
            // Not empty: mergeHead merges only a head that reaches the list.
            const low = head.items
                .map((item) => BigInt(item.id))
                .reduce((min, id) => (id < min ? id : min))
            // The head's cursor continues after its oldest item: `low`.
            const headCursor = head.nextCursor
            gaps.value = gaps.value
                .filter((gap) => low > BigInt(gap.floor))
                .map((gap) =>
                    headCursor !== null && low < BigInt(gap.at)
                        ? { next: headCursor, at: String(low), floor: gap.floor }
                        : gap,
                )
            // The first page may reach below the old cursor (in "unread only" the read
            // ones left the top); then nothing of the tail is kept and the cursor follows it.
            if (
                next.value !== null &&
                nextAt !== null &&
                headCursor !== null &&
                BigInt(nextAt) > low
            ) {
                next.value = headCursor
                nextAt = String(low)
            }
        }
        loaded.value = true
        loadFailed.value = false
    }

    /**
     * The head read from the top did not reach the loaded list within
     * NOTIFICATIONS_GAP_PAGES. Everything loaded stays below it, every segment with its gap and
     * the bottom with its cursor, and a new gap is marked above the loaded list, so a
     * page returned to keeps its position. False when there is nothing to keep: the head is the
     * whole list (no `next`), or no loaded item is left.
     */
    const keepLoadedBelow = (head: Head): boolean => {
        const at = minId(head.items)
        if (!loaded.value || head.nextCursor === null || at === null) return false
        const kept = items.value.filter((item) => !(unreadOnly.value && item.readAt !== null))
        const floor = maxId(kept)
        if (floor === null) return false
        items.value = [...head.items, ...kept]
        gaps.value = [{ next: head.nextCursor, at, floor }, ...gaps.value]
        return true
    }

    /**
     * Reads the next page into a gap, from above; the gap closes when a page reaches the segment
     * below it. The other gaps and the cursor at the bottom stay.
     */
    const fillGap = async (current: NotificationGap): Promise<void> => {
        if (!gaps.value.includes(current) || loadingGap.value) return
        const mine = ticket()
        loadingGap.value = true
        try {
            const response = await notificationsApi.list({
                unread: unreadOnly.value,
                cursor: current.next,
                limit: NOTIFICATIONS_FIRST_PAGE,
            })
            const { data, error } = response
            // The list was read again or changed meanwhile: this page fills an older gap.
            if (
                mine.generation !== generation ||
                mine.seq <= pageSeq ||
                !gaps.value.includes(current)
            ) {
                return
            }
            if (isInvalidCursor(response)) {
                restartList()
                return
            }
            if (error !== null || data?.status !== 'success') {
                loadFailed.value = true
                return
            }
            const floor = BigInt(current.floor)
            const seen = new Set(items.value.map((item) => item.id))
            const missing = data.items.filter(
                (item) => !seen.has(item.id) && BigInt(item.id) > floor,
            )
            const cut = items.value.findIndex((item) => BigInt(item.id) <= floor)
            const at = cut === -1 ? items.value.length : cut
            items.value = [...items.value.slice(0, at), ...missing, ...items.value.slice(at)]
            const reached = data.items.some((item) => BigInt(item.id) <= floor)
            const cursorAt = minId(data.items)
            const cursor = data.nextCursor
            gaps.value = gaps.value.flatMap((gap) => {
                if (gap !== current) return [gap]
                return reached || cursor === null || cursorAt === null
                    ? []
                    : [{ next: cursor, at: cursorAt, floor: gap.floor }]
            })
        } finally {
            loadingGap.value = false
        }
    }

    const readPanel = async (): Promise<void> => {
        const mine = ticket()
        const { data, error } = await notificationsApi.list({ limit: NOTIFICATIONS_PANEL_SIZE })
        if (mine.generation !== generation) return
        if (error !== null || data?.status !== 'success') {
            panelFailed.value = true
            return
        }
        applyCount(mine, data.unreadCount)
        if (mine.seq <= panelSeq) return
        panelSeq = mine.seq
        panelItems.value = data.items
        panelLoaded.value = true
        panelFailed.value = false
    }

    /**
     * What a read covers: the count always; the first page of the history and the
     * panel only when asked for and open. Opening the panel reads the panel alone, so the pages
     * the history has loaded and its cursor stay.
     */
    interface ReadScope {
        page: boolean
        panel: boolean
    }
    const ALL: ReadScope = { page: true, panel: true }
    let pending: ReadScope = { page: false, panel: false }
    const ask = (scope: Partial<ReadScope>): void => {
        pending = {
            page: pending.page || scope.page === true,
            panel: pending.panel || scope.panel === true,
        }
    }

    /** The count, and the first page of each list asked for and open now. */
    const readOnce = async (scope: ReadScope): Promise<void> => {
        const page = scope.page && pageOpen.value > 0
        const panel = scope.panel && panelOpen.value > 0
        if (!page && !panel) {
            const mine = ticket()
            const { data, error } = await notificationsApi.unreadCount()
            if (error !== null || data?.status !== 'success') return
            applyCount(mine, data.unreadCount)
            return
        }
        if (page) await readPage()
        if (panel) await readPanel()
    }

    // Read through a function: `dirty` changes while a read is awaited.
    const askedAgain = (): boolean => dirty

    /** Reads now; asked again while a read is in flight, reads once more after it. */
    const readNow = async (scope: Partial<ReadScope> = ALL): Promise<void> => {
        ask(scope)
        if (!userStore.hasUser()) return
        if (inFlight) {
            dirty = true
            return
        }
        inFlight = true
        try {
            // Not bound to the account it started for: a read asked for the next account while one
            // of the previous account was in flight runs here, for the account of now.
            do {
                dirty = false
                const taken = pending
                pending = { page: false, panel: false }
                await readOnce(taken)
            } while (askedAgain() && userStore.hasUser())
        } finally {
            inFlight = false
        }
    }

    /** Joins the reads asked for within the window into one, covering all their scopes. */
    const refreshSoon = (scope: Partial<ReadScope> = ALL): void => {
        ask(scope)
        if (timer !== undefined) clearTimeout(timer)
        timer = setTimeout(() => {
            timer = undefined
            void readNow({})
        }, NOTIFICATIONS_REFRESH_COALESCE_MS)
    }
    // A handler of the bus gets the event's payload: never take it for a scope.
    const refreshAll = (): void => {
        refreshSoon(ALL)
    }

    /** A page or panel that shows its list mounts; every open has exactly one close. */
    const openList = (view: NotificationListView): void => {
        if (view === 'page') pageOpen.value += 1
        else panelOpen.value += 1
        refreshSoon({ [view]: true })
    }
    const closeList = (view: NotificationListView): void => {
        if (view === 'page') pageOpen.value = Math.max(0, pageOpen.value - 1)
        else panelOpen.value = Math.max(0, panelOpen.value - 1)
    }

    /** Drops the history list and reads its first page again; every answer in flight is dropped. */
    const restartList = (): void => {
        items.value = []
        next.value = null
        nextAt = null
        gaps.value = []
        loaded.value = false
        pageSeq = seq
        void readNow({ page: true })
    }

    const setUnreadOnly = (value: boolean): void => {
        if (unreadOnly.value === value) return
        unreadOnly.value = value
        restartList()
    }

    const loadMore = async (): Promise<void> => {
        const cursor = next.value
        if (cursor === null || loadingMore.value) return
        const mine = ticket()
        loadingMore.value = true
        try {
            const response = await notificationsApi.list({
                unread: unreadOnly.value,
                cursor,
                limit: NOTIFICATIONS_FIRST_PAGE,
            })
            const { data, error } = response
            // The list was read again meanwhile: this page continues an older one. A mark-read or
            // read-all that ended after this page was asked for may leave the cursor as it was, so
            // the cursor alone does not tell; pageSeq does.
            if (mine.generation !== generation || mine.seq <= pageSeq || next.value !== cursor) {
                return
            }
            // A cursor the server no longer reads (a release in between): the first page again.
            if (isInvalidCursor(response)) {
                restartList()
                return
            }
            if (error !== null || data?.status !== 'success') {
                loadFailed.value = true
                return
            }
            const seen = new Set(items.value.map((item) => item.id))
            items.value = [...items.value, ...data.items.filter((item) => !seen.has(item.id))]
            next.value = data.nextCursor
            nextAt = minId(data.items)
        } finally {
            loadingMore.value = false
        }
    }

    /**
     * After a successful mark-read: every read that started before it may carry the old `readAt`,
     * so their list answers are dropped; the read after the mutation brings the rest.
     */
    const markLocallyRead = (ids: (id: string) => boolean): void => {
        pageSeq = Math.max(pageSeq, seq)
        panelSeq = Math.max(panelSeq, seq)
        const now = toIsoDateTime(new Date())
        const mark = (list: NotificationItem[]): NotificationItem[] =>
            list.map((item) =>
                item.readAt === null && ids(item.id) ? { ...item, readAt: now } : item,
            )
        items.value = mark(items.value)
        panelItems.value = mark(panelItems.value)
    }

    /**
     * Marks one notification read. A lost answer leaves the state unknown: nothing is
     * changed here, and the read again after it tells.
     */
    const markRead = async (id: string): Promise<MarkReadOutcome> => {
        const mine = ticket()
        try {
            const { data, error } = await notificationsApi.markRead(id)
            if (error?.transportCode === 404) return { kind: 'gone' }
            if (error !== null || data?.status !== 'success') return { kind: 'error' }
            if (mine.generation === generation) markLocallyRead((itemId) => itemId === id)
            applyCount(mine, data.unreadCount)
            return { kind: 'read', link: data.link }
        } finally {
            refreshSoon()
        }
    }

    /** "Mark all read": every notification up to the newest this view has shown. */
    const markAllRead = async (view: NotificationListView): Promise<boolean> => {
        const upTo = maxId(view === 'page' ? items.value : panelItems.value)
        if (upTo === null) return false
        const bound = BigInt(upTo)
        const mine = ticket()
        try {
            const { data, error } = await notificationsApi.readAll(upTo)
            if (error !== null || data?.status !== 'success') return false
            if (mine.generation === generation) markLocallyRead((id) => BigInt(id) <= bound)
            applyCount(mine, data.unreadCount)
            return true
        } finally {
            refreshSoon()
        }
    }

    /** A sign-out or another account: everything of the previous one is dropped. */
    const reset = (): void => {
        generation += 1
        if (timer !== undefined) clearTimeout(timer)
        timer = undefined
        dirty = false
        pending = { page: false, panel: false }
        unreadCount.value = 0
        items.value = []
        next.value = null
        nextAt = null
        gaps.value = []
        loadingGap.value = false
        loaded.value = false
        loadFailed.value = false
        panelItems.value = []
        panelLoaded.value = false
        panelFailed.value = false
        unreadOnly.value = false
        // pageOpen and panelOpen stay: they count the lists mounted now, which close themselves.
    }

    // Recovery points: the bus does not replay, and the retention job sends no signal.
    const onVisible = (): void => {
        if (document.visibilityState === 'visible') refreshAll()
    }
    eventBus.on('notifications_changed', refreshAll)
    eventBus.on('ws_ready', refreshAll)
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
    onScopeDispose(() => {
        eventBus.off('notifications_changed', refreshAll)
        eventBus.off('ws_ready', refreshAll)
        if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', onVisible)
        }
        if (timer !== undefined) clearTimeout(timer)
    })
    watch(
        () => userStore.user?.id ?? null,
        (id, previous) => {
            if (id === previous) return
            reset()
            if (id !== null) refreshSoon()
        },
        { immediate: true },
    )

    return {
        unreadCount,
        badge,
        items,
        next,
        gaps,
        loadingGap,
        rows,
        loaded,
        loadFailed,
        loadingMore,
        panelItems,
        panelLoaded,
        panelFailed,
        pageOpen,
        panelOpen,
        unreadOnly,
        refreshSoon,
        readNow,
        openList,
        closeList,
        setUnreadOnly,
        loadMore,
        fillGap,
        markRead,
        markAllRead,
        reset,
    }
})

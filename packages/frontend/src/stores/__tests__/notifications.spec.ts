import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick, ref } from 'vue'
import { at } from '../../__tests__/at'

// The unread count is the server's. A WS signal asks to read again, reads
// close together are joined, a read asked for during one in flight runs once more after it, a
// late answer of an older request and any answer for the previous account are dropped.

interface Deferred<T> {
    promise: Promise<T>
    resolve: (value: T) => void
}
const deferred = <T>(): Deferred<T> => {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((r) => {
        resolve = r
    })
    return { promise, resolve }
}
const ok = <T extends object>(data: T) => ({ data: { status: 'success', ...data }, error: null })

const api = vi.hoisted(() => ({
    list: vi.fn(),
    unreadCount: vi.fn(),
    markRead: vi.fn(),
    readAll: vi.fn(),
}))
vi.mock('@/utils/api', () => ({ notificationsApi: api }))

const user = ref<{ id: string } | null>({ id: '7' })
vi.mock('@/stores/user', () => ({
    useUserStore: () => ({
        get user() {
            return user.value
        },
        hasUser: () => user.value !== null,
    }),
}))

const { useNotificationsStore, NOTIFICATIONS_REFRESH_COALESCE_MS, NOTIFICATIONS_GAP_PAGES } =
    await import('../notifications')
const { useEventBus } = await import('@/utils/event-bus')

const item = (id: string, readAt: string | null = null) => ({
    id,
    kind: 'security.logout_all' as const,
    category: 'security' as const,
    params: {},
    link: '/account',
    createdAt: '2026-11-20T10:00:00.000Z',
    readAt,
})

const flush = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
    await nextTick()
}
/** Lets the coalescing timer fire and the reads it starts settle. */
const tick = async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(NOTIFICATIONS_REFRESH_COALESCE_MS)
    await flush()
}

beforeEach(() => {
    vi.useFakeTimers()
    user.value = { id: '7' }
    setActivePinia(createPinia())
    api.unreadCount.mockResolvedValue(ok({ unreadCount: 0 }))
    api.list.mockResolvedValue(ok({ items: [], nextCursor: null, unreadCount: 0 }))
})

afterEach(() => {
    useNotificationsStore().$dispose()
    useEventBus().all.clear()
    vi.clearAllMocks()
    vi.useRealTimers()
})

describe('notifications store', () => {
    it('reads the count once for several signals close together', async () => {
        const store = useNotificationsStore()
        await tick()
        api.unreadCount.mockClear()
        api.unreadCount.mockResolvedValue(ok({ unreadCount: 3 }))

        const bus = useEventBus()
        bus.emit('notifications_changed', {})
        bus.emit('notifications_changed', {})
        bus.emit('ws_ready')
        await tick()

        expect(api.unreadCount).toHaveBeenCalledOnce()
        expect(store.unreadCount).toBe(3)
        expect(store.badge).toBe('3')
    })

    it('a signal during a read in flight gives exactly one more read after it', async () => {
        const store = useNotificationsStore()
        await tick()
        api.unreadCount.mockClear()
        const first = deferred<ReturnType<typeof ok>>()
        api.unreadCount
            .mockReturnValueOnce(first.promise)
            .mockResolvedValueOnce(ok({ unreadCount: 5 }))

        void store.readNow()
        await flush()
        useEventBus().emit('notifications_changed', {})
        await vi.advanceTimersByTimeAsync(NOTIFICATIONS_REFRESH_COALESCE_MS)
        expect(api.unreadCount).toHaveBeenCalledTimes(1)

        first.resolve(ok({ unreadCount: 4 }))
        await flush()
        expect(api.unreadCount).toHaveBeenCalledTimes(2)
        expect(store.unreadCount).toBe(5)

        await tick()
        expect(api.unreadCount).toHaveBeenCalledTimes(2)
    })

    it('an older read answering after a newer read of "mark read" does not change the count', async () => {
        const store = useNotificationsStore()
        await tick()
        const read = deferred<ReturnType<typeof ok>>()
        api.unreadCount.mockReturnValueOnce(read.promise)
        api.markRead.mockResolvedValue(ok({ link: '/account', unreadCount: 1 }))

        void store.readNow()
        await flush()
        await store.markRead('9')
        expect(store.unreadCount).toBe(1)

        read.resolve(ok({ unreadCount: 2 }))
        await flush()
        expect(store.unreadCount).toBe(1)
    })

    it('two reads that commit in reverse order: the count ends as the server has it after both', async () => {
        const store = useNotificationsStore()
        await tick()
        api.unreadCount.mockClear()
        const a = deferred<ReturnType<typeof ok>>()
        const b = deferred<ReturnType<typeof ok>>()
        api.markRead.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise)

        const readA = store.markRead('1')
        const readB = store.markRead('2')
        // The server commits B first (2 left), then A (1 left): A's answer has the newest count,
        // but A started first, so its answer is dropped as the older one.
        b.resolve(ok({ link: null, unreadCount: 2 }))
        await readB
        a.resolve(ok({ link: null, unreadCount: 1 }))
        await readA
        expect(store.unreadCount).toBe(2)

        // Both finished: one more read, started after both commits, gives the server's value.
        api.unreadCount.mockResolvedValue(ok({ unreadCount: 1 }))
        await tick()
        expect(api.unreadCount).toHaveBeenCalledOnce()
        expect(store.unreadCount).toBe(1)
    })

    it('a lost answer of "mark read" changes nothing locally and reads again', async () => {
        const store = useNotificationsStore()
        store.openList('page')
        api.list.mockResolvedValue(ok({ items: [item('5')], nextCursor: null, unreadCount: 1 }))
        await tick()
        api.list.mockClear()
        api.markRead.mockResolvedValue({ data: null, error: { transportCode: 0 } })

        await expect(store.markRead('5')).resolves.toEqual({ kind: 'error' })
        expect(store.items[0]?.readAt).toBeNull()
        expect(store.unreadCount).toBe(1)

        api.list.mockResolvedValue(
            ok({
                items: [item('5', '2026-11-20T10:01:00.000Z')],
                nextCursor: null,
                unreadCount: 0,
            }),
        )
        await tick()
        expect(api.list).toHaveBeenCalledOnce()
        expect(store.unreadCount).toBe(0)
        expect(store.items[0]?.readAt).not.toBeNull()
    })

    it('"mark read" of a missing notification is gone', async () => {
        const store = useNotificationsStore()
        api.markRead.mockResolvedValue({ data: null, error: { transportCode: 404 } })
        await expect(store.markRead('5')).resolves.toEqual({ kind: 'gone' })
    })

    it('reads the first page only while a list is open; a missed signal is recovered', async () => {
        const store = useNotificationsStore()
        await tick()
        api.list.mockClear()
        api.unreadCount.mockClear()

        useEventBus().emit('ws_ready')
        await tick()
        expect(api.list).not.toHaveBeenCalled()
        expect(api.unreadCount).toHaveBeenCalledOnce()

        store.openList('page')
        api.list.mockResolvedValue(ok({ items: [item('3')], nextCursor: null, unreadCount: 1 }))
        await tick()
        expect(store.items.map((n) => n.id)).toEqual(['3'])

        // A signal was missed (the socket was down): ws_ready reads badge and list again.
        api.list.mockResolvedValue(
            ok({ items: [item('4'), item('3')], nextCursor: null, unreadCount: 2 }),
        )
        useEventBus().emit('ws_ready')
        await tick()
        expect(store.items.map((n) => n.id)).toEqual(['4', '3'])
        expect(store.unreadCount).toBe(2)

        // The tab shown again is a recovery point too.
        api.list.mockClear()
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
        await tick()
        expect(api.list).toHaveBeenCalledOnce()
    })

    it('openList and closeList pair; an extra close does not go below zero', () => {
        const store = useNotificationsStore()
        store.openList('page')
        store.openList('page')
        store.closeList('page')
        expect(store.pageOpen).toBe(1)
        store.closeList('page')
        store.closeList('page')
        expect(store.pageOpen).toBe(0)
        store.openList('panel')
        expect(store.panelOpen).toBe(1)
        expect(store.pageOpen).toBe(0)
        // A reset (another account) keeps the lists that are mounted: they close themselves.
        store.reset()
        expect(store.panelOpen).toBe(1)
    })

    it('"mark all read" sends the newest id shown and marks those shown read', async () => {
        const store = useNotificationsStore()
        store.openList('page')
        api.list.mockResolvedValue(
            ok({ items: [item('12'), item('9'), item('100')], nextCursor: null, unreadCount: 3 }),
        )
        await tick()
        api.readAll.mockResolvedValue(ok({ unreadCount: 0 }))

        await store.markAllRead('page')

        expect(api.readAll).toHaveBeenCalledWith('100')
        expect(store.items.every((n) => n.readAt !== null)).toBe(true)
        expect(store.unreadCount).toBe(0)
    })

    it('an answer for the previous account is dropped', async () => {
        const store = useNotificationsStore()
        await tick()
        const late = deferred<ReturnType<typeof ok>>()
        api.unreadCount.mockReturnValueOnce(late.promise)

        void store.readNow()
        await flush()
        user.value = { id: '8' }
        await flush()
        late.resolve(ok({ unreadCount: 42 }))
        await flush()

        expect(store.unreadCount).toBe(0)
    })

    // feat-237 (review of #732, 3): the read asked for the new account while one of the previous
    // account was in flight must still run once that one ends.
    it('after a switch during a read of the previous account, the new account is read', async () => {
        const store = useNotificationsStore()
        await tick()
        api.unreadCount.mockClear()
        const late = deferred<ReturnType<typeof ok>>()
        api.unreadCount
            .mockReturnValueOnce(late.promise)
            .mockResolvedValueOnce(ok({ unreadCount: 7 }))

        void store.readNow()
        await flush()
        user.value = { id: '8' }
        // The switch asks for a read; it fires while the read of account 7 is still in flight.
        await vi.advanceTimersByTimeAsync(NOTIFICATIONS_REFRESH_COALESCE_MS)
        expect(api.unreadCount).toHaveBeenCalledOnce()

        late.resolve(ok({ unreadCount: 42 }))
        await flush()

        expect(api.unreadCount).toHaveBeenCalledTimes(2)
        expect(store.unreadCount).toBe(7)
    })

    // feat-237 (review of #732, 4): the bell panel has its own list; the page keeps its filter.
    it('the panel reads the latest 10 unfiltered and leaves the page filter and items alone', async () => {
        const store = useNotificationsStore()
        store.openList('page')
        api.list.mockResolvedValue(ok({ items: [item('5')], nextCursor: 'c5', unreadCount: 1 }))
        await tick()
        store.setUnreadOnly(true)
        await flush()
        api.list.mockClear()
        api.list.mockImplementation((query: { unread?: boolean; limit?: number }) =>
            Promise.resolve(
                query.limit === 10
                    ? ok({
                          items: [item('9', '2026-11-20T10:01:00.000Z'), item('5')],
                          nextCursor: null,
                          unreadCount: 1,
                      })
                    : ok({ items: [item('5')], nextCursor: null, unreadCount: 1 }),
            ),
        )

        store.openList('panel')
        await tick()

        expect(store.unreadOnly).toBe(true)
        // Opening the panel reads the panel alone, not the history page.
        expect(api.list).toHaveBeenCalledExactlyOnceWith({ limit: 10 })
        expect(store.items.map((n) => n.id)).toEqual(['5'])
        expect(store.panelItems.map((n) => n.id)).toEqual(['9', '5'])

        api.readAll.mockResolvedValue(ok({ unreadCount: 0 }))
        await store.markAllRead('panel')
        expect(api.readAll).toHaveBeenCalledWith('9')
    })

    // feat-447: after a release an old cursor is refused with invalid_cursor; the list starts over.
    it('a cursor the server no longer reads drops the list and reads the first page again', async () => {
        const store = useNotificationsStore()
        store.openList('page')
        api.list.mockResolvedValueOnce(
            ok({ items: [item('30'), item('29')], nextCursor: 'stale', unreadCount: 4 }),
        )
        await tick()
        api.list.mockResolvedValueOnce({
            data: {
                status: 'error',
                code: 'bad_request',
                message: 'Invalid cursor',
                reason: 'invalid_cursor',
            },
            error: { code: 'bad_request', transportCode: 400, message: 'Invalid cursor' },
        })
        api.list.mockResolvedValueOnce(
            ok({ items: [item('31'), item('30')], nextCursor: 'c30', unreadCount: 5 }),
        )
        await store.loadMore()
        await flush()

        expect(api.list).toHaveBeenNthCalledWith(2, { unread: false, cursor: 'stale', limit: 20 })
        expect(api.list).toHaveBeenLastCalledWith({ unread: false, limit: 20 })
        expect(store.items.map((n) => n.id)).toEqual(['31', '30'])
        expect(store.next).toBe('c30')
        expect(store.loadFailed).toBe(false)
    })

    // feat-238 (re-review of #736, 1): the bell must not throw away the pages the history loaded.
    it('opening the panel keeps the second page of the history and its cursor', async () => {
        const store = useNotificationsStore()
        store.openList('page')
        api.list.mockResolvedValueOnce(
            ok({ items: [item('30'), item('29')], nextCursor: 'c29', unreadCount: 4 }),
        )
        await tick()
        api.list.mockResolvedValueOnce(
            ok({ items: [item('28'), item('27')], nextCursor: 'c27', unreadCount: 4 }),
        )
        await store.loadMore()
        expect(store.items.map((n) => n.id)).toEqual(['30', '29', '28', '27'])
        expect(store.next).toBe('c27')

        api.list.mockClear()
        api.list.mockResolvedValue(ok({ items: [item('30')], nextCursor: null, unreadCount: 4 }))
        store.openList('panel')
        await tick()

        expect(api.list).toHaveBeenCalledExactlyOnceWith({ limit: 10 })
        expect(store.items.map((n) => n.id)).toEqual(['30', '29', '28', '27'])
        expect(store.next).toBe('c27')
    })

    // feat-238 (re-review of #736, 2): a read that started before a successful mark-read must
    // not put the old readAt back into either list.
    it.each([
        ['mark read', (store: ReturnType<typeof useNotificationsStore>) => store.markRead('5')],
        [
            'mark all read',
            (store: ReturnType<typeof useNotificationsStore>) => store.markAllRead('page'),
        ],
    ])('a GET answering after a successful %s does not undo it', async (_label, mutate) => {
        const store = useNotificationsStore()
        store.openList('page')
        store.openList('panel')
        api.list.mockResolvedValue(ok({ items: [item('5')], nextCursor: null, unreadCount: 1 }))
        await tick()
        expect(store.items[0]?.readAt).toBeNull()

        // A read starts before the mutation and answers after it, with the old state.
        const late = deferred<ReturnType<typeof ok>>()
        const lateAnswer = ok({ items: [item('5')], nextCursor: null, unreadCount: 1 })
        api.list.mockReturnValueOnce(late.promise)
        void store.readNow()
        await flush()
        api.markRead.mockResolvedValue(ok({ link: '/account', unreadCount: 0 }))
        api.readAll.mockResolvedValue(ok({ unreadCount: 0 }))
        await mutate(store)
        // From now on the server has it read; only the late answer is old.
        api.list.mockResolvedValue(
            ok({
                items: [item('5', '2026-11-21T10:00:00.000Z')],
                nextCursor: null,
                unreadCount: 0,
            }),
        )
        expect(store.items[0]?.readAt).not.toBeNull()
        expect(store.panelItems[0]?.readAt).not.toBeNull()

        late.resolve(lateAnswer)
        await flush()

        expect(store.items[0]?.readAt).not.toBeNull()
        expect(store.panelItems[0]?.readAt).not.toBeNull()
        expect(store.unreadCount).toBe(0)
    })

    // feat-239 (re-review of #739): read-all can leave the cursor as it was, so the cursor alone
    // does not tell that a "load more" answer is older than the mutation.
    it('a "load more" answer started before read-all is dropped though the cursor is the same', async () => {
        const store = useNotificationsStore()
        store.openList('page')
        api.list.mockResolvedValueOnce(
            ok({ items: [item('30'), item('29')], nextCursor: 'c29', unreadCount: 3 }),
        )
        await tick()

        const late = deferred<ReturnType<typeof ok>>()
        api.list.mockReturnValueOnce(late.promise)
        const more = store.loadMore()
        await flush()

        api.readAll.mockResolvedValue(ok({ unreadCount: 0 }))
        expect(await store.markAllRead('page')).toBe(true)
        // The read after the mutation brings the first page back with the same cursor.
        api.list.mockResolvedValue(
            ok({
                items: [
                    item('30', '2026-11-21T10:00:00.000Z'),
                    item('29', '2026-11-21T10:00:00.000Z'),
                ],
                nextCursor: 'c29',
                unreadCount: 0,
            }),
        )
        await tick()
        expect(store.next).toBe('c29')

        late.resolve(ok({ items: [item('28')], nextCursor: null, unreadCount: 3 }))
        await more

        expect(store.items.map((n) => n.id)).toEqual(['30', '29'])
        expect(store.items.every((n) => n.readAt !== null)).toBe(true)
        expect(store.next).toBe('c29')
        expect(store.unreadCount).toBe(0)
    })

    // Coming back to the history reads it again; the pages loaded stay, so the
    // position below the first page can be restored.
    it('a read again keeps the loaded tail and its cursor, adds new ones on top', async () => {
        const store = useNotificationsStore()
        store.openList('page')
        api.list.mockResolvedValueOnce(
            ok({ items: [item('30'), item('29')], nextCursor: 'c29', unreadCount: 4 }),
        )
        await tick()
        api.list.mockResolvedValueOnce(
            ok({ items: [item('28'), item('27')], nextCursor: 'c27', unreadCount: 4 }),
        )
        await store.loadMore()
        store.closeList('page')

        // Meanwhile 31 arrived and 29 was read elsewhere.
        api.list.mockResolvedValue(
            ok({
                items: [item('31'), item('30'), item('29', '2026-11-21T10:00:00.000Z')],
                nextCursor: 'c29',
                unreadCount: 4,
            }),
        )
        store.openList('page')
        await tick()

        expect(store.items.map((n) => n.id)).toEqual(['31', '30', '29', '28', '27'])
        expect(store.items.find((n) => n.id === '29')?.readAt).toBe('2026-11-21T10:00:00.000Z')
        expect(store.next).toBe('c27')
    })

    // Review fix: what the server no longer returns within the range the first page covers is
    // gone from the list; the tail below that range stays.
    it('a read again drops loaded items the first page no longer returns in its range', async () => {
        const store = useNotificationsStore()
        store.openList('page')
        api.list.mockResolvedValueOnce(
            ok({ items: [item('30'), item('29')], nextCursor: 'c29', unreadCount: 4 }),
        )
        await tick()
        api.list.mockResolvedValueOnce(
            ok({ items: [item('28'), item('27')], nextCursor: 'c27', unreadCount: 4 }),
        )
        await store.loadMore()

        // 29 was deleted on the server, 31 arrived.
        api.list.mockResolvedValue(
            ok({ items: [item('31'), item('30'), item('28')], nextCursor: 'c28', unreadCount: 3 }),
        )
        useEventBus().emit('notifications_changed', {})
        await tick()

        expect(store.items.map((n) => n.id)).toEqual(['31', '30', '28', '27'])
        expect(store.next).toBe('c27')
    })

    it('in "unread only" a notification read here or elsewhere leaves the list', async () => {
        const store = useNotificationsStore()
        store.openList('page')
        await tick()
        api.list.mockResolvedValueOnce(
            ok({ items: [item('30'), item('29')], nextCursor: 'c29', unreadCount: 4 }),
        )
        store.setUnreadOnly(true)
        await flush()
        api.list.mockResolvedValueOnce(
            ok({ items: [item('28'), item('27')], nextCursor: 'c27', unreadCount: 4 }),
        )
        await store.loadMore()

        // 30 is read here, 29 elsewhere; 27 (in the tail) is read here too.
        api.markRead.mockResolvedValue(ok({ link: null, unreadCount: 2 }))
        api.list.mockResolvedValue(ok({ items: [item('28')], nextCursor: 'c28', unreadCount: 2 }))
        await store.markRead('30')
        await store.markRead('27')
        await tick()

        expect(api.list).toHaveBeenLastCalledWith({ unread: true, limit: 20 })
        expect(store.items.map((n) => n.id)).toEqual(['28'])
        expect(store.next).toBe('c27')
    })

    // In "unread only" the read ones leave the top, so the first page read again reaches
    // below the old cursor; the cursor follows it, or "show more" asks for ids already loaded.
    it('a first page read again that reaches below the cursor moves the cursor down', async () => {
        const store = useNotificationsStore()
        store.openList('page')
        await tick()
        api.list.mockResolvedValueOnce(
            ok({ items: [item('30'), item('29'), item('28')], nextCursor: 'c28', unreadCount: 6 }),
        )
        store.setUnreadOnly(true)
        await flush()
        expect(store.next).toBe('c28')

        // 30 and 29 were read elsewhere: the first page now goes down to 26.
        api.list.mockResolvedValue(
            ok({ items: [item('28'), item('27'), item('26')], nextCursor: 'c26', unreadCount: 4 }),
        )
        useEventBus().emit('notifications_changed', {})
        await tick()

        expect(store.items.map((n) => n.id)).toEqual(['28', '27', '26'])
        expect(store.next).toBe('c26')

        api.list.mockResolvedValueOnce(
            ok({ items: [item('25'), item('24')], nextCursor: null, unreadCount: 4 }),
        )
        await store.loadMore()
        expect(api.list).toHaveBeenLastCalledWith({ unread: true, cursor: 'c26', limit: 20 })
        expect(store.items.map((n) => n.id)).toEqual(['28', '27', '26', '25', '24'])
    })

    it('a first page read again that is the whole list replaces it and its cursor', async () => {
        const store = useNotificationsStore()
        store.openList('page')
        api.list.mockResolvedValueOnce(
            ok({ items: [item('30'), item('29')], nextCursor: 'c29', unreadCount: 2 }),
        )
        await tick()
        api.list.mockResolvedValueOnce(
            ok({ items: [item('28')], nextCursor: null, unreadCount: 2 }),
        )
        await store.loadMore()

        api.list.mockResolvedValue(
            ok({ items: [item('30'), item('28')], nextCursor: null, unreadCount: 2 }),
        )
        useEventBus().emit('notifications_changed', {})
        await tick()

        expect(store.items.map((n) => n.id)).toEqual(['30', '28'])
        expect(store.next).toBeNull()
    })

    // Second review of feat-306 (spec US 6): a full page of new ones arrived while a notification
    // of the second page was open. The first page does not reach the list: the pages after it are
    // read until one does, and the loaded tail stays with its cursor.
    it('a first page read again above a gap reads on until it reaches the list', async () => {
        const ids = (from: number, to: number) =>
            Array.from({ length: from - to + 1 }, (_, i) => item(String(from - i)))
        const store = useNotificationsStore()
        store.openList('page')
        api.list.mockResolvedValueOnce(
            ok({ items: ids(100, 81), nextCursor: 'c81', unreadCount: 40 }),
        )
        await tick()
        api.list.mockResolvedValueOnce(
            ok({ items: ids(80, 61), nextCursor: 'c61', unreadCount: 40 }),
        )
        await store.loadMore()

        api.list.mockImplementation((query: { cursor?: string }) =>
            Promise.resolve(
                query.cursor === undefined
                    ? ok({ items: ids(120, 101), nextCursor: 'c101', unreadCount: 60 })
                    : ok({ items: ids(100, 81), nextCursor: 'c81', unreadCount: 60 }),
            ),
        )
        useEventBus().emit('notifications_changed', {})
        await tick()

        expect(api.list).toHaveBeenLastCalledWith({ unread: false, cursor: 'c101', limit: 20 })
        expect(store.items.map((n) => n.id)).toEqual(ids(120, 61).map((n) => n.id))
        expect(store.next).toBe('c61')
    })

    // feat-309 (second review, item 2): a gap the capped pages do not close no longer replaces the
    // list. The loaded list stays below a gap marker with its cursor; the gap is read on demand.
    // feat-310 (third review, item 3): a second such gap keeps every loaded segment too.
    describe('a gap the capped pages do not close', () => {
        const ids = (from: number, to: number) =>
            Array.from({ length: from - to + 1 }, (_, i) => item(String(from - i)))
        const idsOf = (list: readonly { id: string }[]) => list.map((n) => n.id)
        type Store = ReturnType<typeof useNotificationsStore>
        /** The rows as ids, a gap as `gap:<floor>`. */
        const rowsOf = (store: Store) =>
            store.rows.map((row) => (row.kind === 'item' ? row.item.id : `gap:${row.gap.floor}`))

        /** Every read from the top starts at `top` and goes down in pages of two, never ending. */
        const readAgainFrom = async (top: number) => {
            // A cursor is `c<id>`: opaque to the store, read back here by the fake server.
            api.list.mockImplementation((query: { cursor?: string }) => {
                const from = query.cursor === undefined ? top : Number(query.cursor.slice(1)) - 1
                return Promise.resolve(
                    ok({
                        items: ids(from, from - 1),
                        nextCursor: `c${String(from - 1)}`,
                        unreadCount: 2,
                    }),
                )
            })
            useEventBus().emit('notifications_changed', {})
            await tick()
        }
        /** The ids a read again from `top` brings: the first page and the capped pages after it. */
        const headFrom = (top: number) =>
            idsOf(ids(top, top - 2 * (1 + NOTIFICATIONS_GAP_PAGES) + 1))

        /** A loaded list of 40..21 (cursor 21), then a read again that starts far above it. */
        const loadAndReadAgainAbove = async () => {
            const store = useNotificationsStore()
            store.openList('page')
            api.list.mockResolvedValueOnce(
                ok({ items: ids(40, 31), nextCursor: 'c31', unreadCount: 2 }),
            )
            await tick()
            api.list.mockResolvedValueOnce(
                ok({ items: ids(30, 21), nextCursor: 'c21', unreadCount: 2 }),
            )
            await store.loadMore()
            await readAgainFrom(1000)
            return store
        }

        it('keeps the loaded list and its cursor below a gap marker', async () => {
            const store = await loadAndReadAgainAbove()

            expect(api.list.mock.calls.length).toBe(2 + 1 + NOTIFICATIONS_GAP_PAGES)
            const head = headFrom(1000)
            expect(rowsOf(store)).toEqual([...head, 'gap:40', ...idsOf(ids(40, 21))])
            const last = at(head, head.length - 1)
            expect(store.gaps).toEqual([{ next: `c${last}`, at: last, floor: '40' }])
            expect(store.next).toBe('c21')
        })

        it('every row has its own key; a row keeps its key when a gap appears above it', async () => {
            const store = useNotificationsStore()
            store.openList('page')
            api.list.mockResolvedValueOnce(
                ok({ items: ids(40, 31), nextCursor: 'c31', unreadCount: 2 }),
            )
            await tick()
            const before = store.rows.find((row) => row.kind === 'item' && row.item.id === '35')

            await readAgainFrom(1000)

            const keys = store.rows.map((row) => row.key)
            expect(new Set(keys).size).toBe(keys.length)
            const after = store.rows.find((row) => row.kind === 'item' && row.item.id === '35')
            expect(after?.key).toBe(before?.key)
        })

        it('"show missed" reads into the gap from above and closes it on reaching the list', async () => {
            const store = await loadAndReadAgainAbove()
            const gap = at(store.gaps, 0, 'gap')
            const cursor = gap.next

            api.list.mockResolvedValueOnce(
                ok({ items: ids(Number(gap.at) - 1, 50), nextCursor: 'c50', unreadCount: 2 }),
            )
            await store.fillGap(gap)
            expect(api.list).toHaveBeenLastCalledWith({ unread: false, cursor, limit: 20 })
            expect(store.gaps).toEqual([{ next: 'c50', at: '50', floor: '40' }])

            api.list.mockResolvedValueOnce(
                ok({ items: ids(49, 39), nextCursor: 'c39', unreadCount: 2 }),
            )
            await store.fillGap(at(store.gaps, 0, 'gap'))
            expect(store.gaps).toEqual([])
            expect(rowsOf(store)).toEqual(idsOf(ids(1000, 21)))
            expect(store.next).toBe('c21')
        })

        it('"show more" still goes on below the list', async () => {
            const store = await loadAndReadAgainAbove()
            api.list.mockResolvedValueOnce(
                ok({ items: ids(20, 11), nextCursor: null, unreadCount: 2 }),
            )
            await store.loadMore()
            expect(api.list).toHaveBeenLastCalledWith({ unread: false, cursor: 'c21', limit: 20 })
            expect(rowsOf(store).slice(-31)).toEqual(['gap:40', ...idsOf(ids(40, 11))])
        })

        it('a read again that reaches the list keeps the gap', async () => {
            const store = await loadAndReadAgainAbove()
            const gaps = store.gaps
            const head = headFrom(1000)
            api.list.mockImplementation(() =>
                Promise.resolve(
                    ok({
                        items: [item('1001'), item(at(head, 0)), item(at(head, 1))],
                        nextCursor: `c${at(head, 1)}`,
                        unreadCount: 2,
                    }),
                ),
            )
            useEventBus().emit('notifications_changed', {})
            await tick()

            expect(store.gaps).toEqual(gaps)
            expect(rowsOf(store)).toEqual(['1001', ...head, 'gap:40', ...idsOf(ids(40, 21))])
        })

        it('a second gap keeps every loaded segment, each gap with its own cursor', async () => {
            const store = await loadAndReadAgainAbove()
            const firstHead = headFrom(1000)
            const firstGap = at(store.gaps, 0, 'gap')

            await readAgainFrom(5000)

            const secondHead = headFrom(5000)
            expect(rowsOf(store)).toEqual([
                ...secondHead,
                'gap:1000',
                ...firstHead,
                'gap:40',
                ...idsOf(ids(40, 21)),
            ])
            const secondLast = at(secondHead, secondHead.length - 1)
            expect(store.gaps).toEqual([
                { next: `c${secondLast}`, at: secondLast, floor: '1000' },
                firstGap,
            ])
            expect(store.next).toBe('c21')

            // Filling the lower gap leaves the upper one.
            api.list.mockResolvedValueOnce(
                ok({ items: ids(Number(firstGap.at) - 1, 39), nextCursor: 'c39', unreadCount: 2 }),
            )
            await store.fillGap(at(store.gaps, 1, 'gap'))
            expect(store.gaps).toHaveLength(1)
            expect(at(store.gaps, 0, 'gap').floor).toBe('1000')
            expect(rowsOf(store).slice(secondHead.length + 1)).toEqual(idsOf(ids(1000, 21)))
        })

        it('a fill answered after a read again is dropped', async () => {
            const store = await loadAndReadAgainAbove()
            const late = deferred<unknown>()
            api.list.mockReturnValueOnce(late.promise)
            const fill = store.fillGap(at(store.gaps, 0, 'gap'))
            useEventBus().emit('notifications_changed', {})
            await tick()
            const before = idsOf(store.items)

            late.resolve(ok({ items: ids(500, 499), nextCursor: 'c499', unreadCount: 2 }))
            await fill
            expect(idsOf(store.items)).toEqual(before)
        })

        it('switching to "unread only" drops the gaps', async () => {
            const store = await loadAndReadAgainAbove()
            api.list.mockReset()
            api.list.mockResolvedValue(
                ok({ items: [item('29')], nextCursor: null, unreadCount: 1 }),
            )
            store.setUnreadOnly(true)
            await flush()
            expect(store.gaps).toEqual([])
            expect(rowsOf(store)).toEqual(['29'])
        })
    })

    it('a first page read again that shares nothing with the list replaces it', async () => {
        const store = useNotificationsStore()
        store.openList('page')
        await tick()
        expect(store.items).toEqual([])

        api.list.mockResolvedValue(
            ok({ items: [item('31'), item('30')], nextCursor: 'c30', unreadCount: 2 }),
        )
        useEventBus().emit('notifications_changed', {})
        await tick()

        expect(store.items.map((n) => n.id)).toEqual(['31', '30'])
        expect(store.next).toBe('c30')
    })

    it('switching to "unread only" still replaces the list and its cursor', async () => {
        const store = useNotificationsStore()
        store.openList('page')
        api.list.mockResolvedValueOnce(
            ok({ items: [item('30'), item('29')], nextCursor: 'c29', unreadCount: 1 }),
        )
        await tick()

        api.list.mockResolvedValueOnce(
            ok({ items: [item('29')], nextCursor: null, unreadCount: 1 }),
        )
        store.setUnreadOnly(true)
        await flush()

        expect(api.list).toHaveBeenLastCalledWith({ unread: true, limit: 20 })
        expect(store.items.map((n) => n.id)).toEqual(['29'])
        expect(store.next).toBeNull()
    })

    it('caps the badge at 99+', async () => {
        const store = useNotificationsStore()
        api.unreadCount.mockResolvedValue(ok({ unreadCount: 100 }))
        await tick()
        expect(store.badge).toBe('99+')
    })
})

// @vitest-environment node
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getChatHistory = vi.fn()
const deleteChatHistory = vi.fn()

vi.mock('@/modules/support/api', () => ({
    INVALID_HISTORY_CURSOR: 'invalid_cursor',
    supportApi: { getChatHistory, deleteChatHistory },
}))

const msg = (id: number, content = `m${String(id)}`) => ({
    id: String(id),
    role: id % 2 === 1 ? ('user' as const) : ('assistant' as const),
    content,
    screenshots: null,
    createdAt: '2026-11-01T10:00:00.000Z',
})
// A page with more before it carries a cursor; the store sends it back unread.
const page = (ids: number[], hasMore: boolean) => ({
    messages: ids.map((id) => msg(id)),
    nextCursor: hasMore ? `c${String(ids[0])}` : null,
})

async function freshStore() {
    setActivePinia(createPinia())
    const { useSupportStore } = await import('../support')
    return useSupportStore()
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-01T10:00:00.000Z'))
})

afterEach(() => {
    vi.useRealTimers()
    vi.resetModules()
    vi.clearAllMocks()
})

describe('support store: the optimistic message', () => {
    it('gives every message its own id, even within one millisecond', async () => {
        const store = await freshStore()

        const first = store.addUserMessage('a')
        store.completeStreaming('greeting')
        const second = store.addUserMessage('b')

        const ids = store.messages.map((m) => m.id)
        expect(new Set(ids).size).toBe(ids.length)
        expect(first).not.toBe(second)
    })

    // Review of feat-063: the greeting finishes after the user's message was added and
    // before the refusal arrives, so the user's message is no longer the last one.
    it('takes back the rejected message even when the greeting completed after it', async () => {
        const store = await freshStore()
        const id = store.addUserMessage('hello')
        store.completeStreaming('Welcome! How can I help?')

        store.removeMessage(id)

        expect(store.messages.map((m) => m.content)).toEqual(['Welcome! How can I help?'])
    })

    it('takes back only the message it was given', async () => {
        const store = await freshStore()
        store.addUserMessage('earlier')
        const id = store.addUserMessage('rejected')

        store.removeMessage(id)

        expect(store.messages.map((m) => m.content)).toEqual(['earlier'])
    })

    it('ignores an id that is no longer there', async () => {
        const store = await freshStore()
        store.addUserMessage('kept')

        store.removeMessage('nope')

        expect(store.messages).toHaveLength(1)
    })
})

// feat-063, D3: the history arrives a page at a time; "show earlier" fetches the page the cursor
// of the oldest page names (feat-447), and the list never holds a message twice.
describe('support store: the history in pages', () => {
    it('loads the latest page and remembers whether older messages exist', async () => {
        const store = await freshStore()
        getChatHistory.mockResolvedValue(page([8, 9, 10], true))

        await store.loadHistory()

        expect(store.messages.map((m) => m.id)).toEqual(['8', '9', '10'])
        expect(store.hasMoreHistory).toBe(true)
    })

    it('shows earlier messages: follows the cursor of the oldest page and puts them in front', async () => {
        const store = await freshStore()
        getChatHistory.mockResolvedValueOnce(page([8, 9, 10], true))
        await store.loadHistory()
        getChatHistory.mockResolvedValueOnce(page([5, 6, 7], false))

        const added = await store.loadEarlier()

        expect(getChatHistory).toHaveBeenLastCalledWith({ cursor: 'c8' })
        expect(store.messages.map((m) => m.id)).toEqual(['5', '6', '7', '8', '9', '10'])
        expect(store.hasMoreHistory).toBe(false)
        expect(added).toBe(3)
    })

    it('does not add a message it already has', async () => {
        const store = await freshStore()
        getChatHistory.mockResolvedValueOnce(page([8, 9, 10], true))
        await store.loadHistory()
        getChatHistory.mockResolvedValueOnce(page([7, 8], false))

        const added = await store.loadEarlier()

        expect(store.messages.map((m) => m.id)).toEqual(['7', '8', '9', '10'])
        expect(added).toBe(1)
    })

    it('follows the cursor of the server, whatever was added here and not yet stored', async () => {
        const store = await freshStore()
        getChatHistory.mockResolvedValueOnce(page([8, 9, 10], true))
        await store.loadHistory()
        // A message of this session, in front of the server's (e.g. a greeting that arrived
        // before the history did): it changes nothing of the cursor.
        store.completeStreaming('Welcome!')
        store.messages = [...store.messages.slice(-1), ...store.messages.slice(0, -1)]
        store.addUserMessage('typed just now')
        getChatHistory.mockResolvedValueOnce(page([6, 7], true))

        await store.loadEarlier()

        expect(getChatHistory).toHaveBeenLastCalledWith({ cursor: 'c8' })
        expect(store.messages.map((m) => m.id)).toEqual([
            '6',
            '7',
            'local-1',
            '8',
            '9',
            '10',
            'local-2',
        ])
    })

    it('does nothing when there is nothing earlier', async () => {
        const store = await freshStore()
        getChatHistory.mockResolvedValueOnce(page([1, 2], false))
        await store.loadHistory()
        getChatHistory.mockClear()

        expect(await store.loadEarlier()).toBe(0)
        expect(getChatHistory).not.toHaveBeenCalled()
    })

    it('asks for one page at a time', async () => {
        const store = await freshStore()
        getChatHistory.mockResolvedValueOnce(page([8, 9, 10], true))
        await store.loadHistory()
        let finish: (value: ReturnType<typeof page>) => void = () => undefined
        getChatHistory.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))

        const first = store.loadEarlier()
        const second = await store.loadEarlier()
        finish(page([5, 6, 7], false))
        await first

        expect(second).toBe(0)
        expect(getChatHistory).toHaveBeenCalledTimes(2) // the latest page, and one earlier
        expect(store.isLoadingEarlier).toBe(false)
    })

    it('keeps what it has and shows an error when the earlier page cannot be read', async () => {
        const store = await freshStore()
        getChatHistory.mockResolvedValueOnce(page([8, 9, 10], true))
        await store.loadHistory()
        getChatHistory.mockResolvedValueOnce(null)

        expect(await store.loadEarlier()).toBe(0)

        expect(store.messages.map((m) => m.id)).toEqual(['8', '9', '10'])
        expect(store.hasMoreHistory).toBe(true)
        expect(store.error).not.toBeNull()
        expect(store.isLoadingEarlier).toBe(false)
    })

    it('reads the latest page again when the server no longer reads the cursor', async () => {
        const store = await freshStore()
        getChatHistory.mockResolvedValueOnce(page([8, 9, 10], true))
        await store.loadHistory()
        getChatHistory.mockResolvedValueOnce('invalid_cursor')
        getChatHistory.mockResolvedValueOnce(page([9, 10, 11], true))

        expect(await store.loadEarlier()).toBe(0)

        expect(getChatHistory).toHaveBeenNthCalledWith(2, { cursor: 'c8' })
        expect(getChatHistory).toHaveBeenLastCalledWith({ signal: expect.any(AbortSignal) })
        expect(store.messages.map((m) => m.id)).toEqual(['9', '10', '11'])
        expect(store.hasMoreHistory).toBe(true)
        expect(store.error).toBeNull()
    })

    it('an invalid cursor answered after the conversation was cleared reads nothing again', async () => {
        const store = await freshStore()
        getChatHistory.mockResolvedValueOnce(page([8, 9, 10], true))
        await store.loadHistory()
        let answer: (value: unknown) => void = () => undefined
        getChatHistory.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
        deleteChatHistory.mockResolvedValue(true)

        const earlier = store.loadEarlier()
        await store.clearHistory()
        answer('invalid_cursor')

        expect(await earlier).toBe(0)
        expect(getChatHistory).toHaveBeenCalledTimes(2)
        expect(store.messages).toEqual([])
        expect(store.hasMoreHistory).toBe(false)
    })

    it('does not wipe the conversation when the latest page cannot be read', async () => {
        const store = await freshStore()
        getChatHistory.mockResolvedValueOnce(page([8, 9, 10], false))
        await store.loadHistory()
        getChatHistory.mockResolvedValueOnce(null)

        await store.loadHistory()

        expect(store.messages.map((m) => m.id)).toEqual(['8', '9', '10'])
        expect(store.error).not.toBeNull()
    })

    it('forgets the pages on reset', async () => {
        const store = await freshStore()
        getChatHistory.mockResolvedValueOnce(page([8, 9, 10], true))
        await store.loadHistory()

        store.reset()

        expect(store.hasMoreHistory).toBe(false)
        expect(store.messages).toEqual([])
    })
})

// Second review of feat-306: a read waits only for the sends on their way; a message not handed
// over yet, or one whose send got no answer, is kept until the history has its client id.
describe('support store: the messages added here and a history read', () => {
    it('does not wait for a message not handed over yet, and keeps it', async () => {
        const store = await freshStore()
        getChatHistory.mockResolvedValue(page([1], false))
        const id = store.addUserMessage('queued', 'c-1')

        await store.loadHistory()

        expect(store.messages.map((m) => m.id)).toEqual(['1', id])
        expect(store.deliveryOf(id)).toBe('queued')
    })

    it('waits for a message handed over until its send is answered', async () => {
        const store = await freshStore()
        getChatHistory.mockResolvedValue(page([1], false))
        const id = store.addUserMessage('on its way', 'c-1')
        expect(await store.handOver(id)).toBe(true)

        const read = store.loadHistory()
        await Promise.resolve()
        expect(getChatHistory).not.toHaveBeenCalled()

        store.markUnconfirmed(id)
        await read
        expect(getChatHistory).toHaveBeenCalledOnce()
        expect(store.messages.map((m) => m.id)).toEqual(['1', id])
        expect(store.deliveryOf(id)).toBe('unconfirmed')
    })

    it('replaces an unconfirmed message by the stored one with its client id', async () => {
        const store = await freshStore()
        const id = store.addUserMessage('lost answer', 'c-1')
        await store.handOver(id)
        store.markUnconfirmed(id)
        getChatHistory.mockResolvedValue({
            messages: [{ ...msg(1, 'lost answer'), clientMessageId: 'c-1' }],
            hasMore: false,
        })

        await store.loadHistory()

        expect(store.messages.map((m) => m.id)).toEqual(['1'])
        expect(store.isUnsent(id)).toBe(false)
        expect(store.deliveryOf(id)).toBeUndefined()
    })

    it('keeps an accepted message until the history has it (it is stored after `ok`)', async () => {
        const store = await freshStore()
        const id = store.addUserMessage('accepted', 'c-1')
        await store.handOver(id)
        store.settleMessage(id)
        getChatHistory.mockResolvedValueOnce(page([1], false))

        await store.loadHistory()
        expect(store.messages.map((m) => m.id)).toEqual(['1', id])
        expect(store.deliveryOf(id)).toBe('accepted')

        getChatHistory.mockResolvedValueOnce({
            messages: [msg(1), { ...msg(3, 'accepted'), clientMessageId: 'c-1' }],
            hasMore: false,
        })
        await store.loadHistory()
        expect(store.messages.map((m) => m.id)).toEqual(['1', '3'])
        expect(store.isUnsent(id)).toBe(false)
    })

    // feat-309 (second review, item 1): a message queued behind a history read must not be sent
    // after the conversation was cleared.
    it('hands over nothing queued before the conversation was cleared', async () => {
        const store = await freshStore()
        let finishRead!: (value: unknown) => void
        getChatHistory.mockReturnValueOnce(new Promise((resolve) => (finishRead = resolve)))
        const read = store.loadHistory()
        const id = store.addUserMessage('queued behind the read', 'c-1')
        const handed = store.handOver(id)
        deleteChatHistory.mockResolvedValueOnce(true)

        await store.clearHistory()
        finishRead(page([], false))
        await read

        expect(await handed).toBe(false)
        expect(store.isUnsent(id)).toBe(false)
        expect(store.messages).toEqual([])
    })

    // feat-310 (third review, item 1): a read that started before the deletion and is answered
    // after it must not bring the deleted messages back.
    it('drops the answer of a read that started before the conversation was cleared', async () => {
        const store = await freshStore()
        let finishRead!: (value: unknown) => void
        getChatHistory.mockReturnValueOnce(new Promise((resolve) => (finishRead = resolve)))
        const read = store.loadHistory()
        await Promise.resolve()
        await Promise.resolve()
        expect(getChatHistory).toHaveBeenCalledOnce()
        deleteChatHistory.mockResolvedValueOnce(true)

        await store.clearHistory()
        finishRead(page([1, 2, 3], false))
        await read

        expect(store.messages).toEqual([])
        expect(store.error).toBeNull()
        expect(store.historyResource.isLoaded).toBe(true)
    })

    it('a failed deletion lets the read in flight show the history', async () => {
        const store = await freshStore()
        let finishRead!: (value: unknown) => void
        getChatHistory.mockReturnValueOnce(new Promise((resolve) => (finishRead = resolve)))
        const read = store.loadHistory()
        await Promise.resolve()
        await Promise.resolve()
        deleteChatHistory.mockResolvedValueOnce(false)

        await store.clearHistory()
        finishRead(page([1, 2], false))
        await read

        expect(store.messages.map((m) => m.id)).toEqual(['1', '2'])
    })

    it('sends a message added while the deletion runs, after it', async () => {
        const store = await freshStore()
        const old = store.addUserMessage('before the clear', 'c-1')
        let finishDelete!: (ok: boolean) => void
        deleteChatHistory.mockReturnValueOnce(new Promise((resolve) => (finishDelete = resolve)))
        const clear = store.clearHistory()
        const id = store.addUserMessage('during the clear', 'c-2')
        const handed = store.handOver(id)
        await Promise.resolve()
        expect(store.deliveryOf(id)).toBe('queued')

        finishDelete(true)
        await clear

        expect(await handed).toBe(true)
        expect(store.isUnsent(old)).toBe(false)
        expect(store.messages.map((m) => m.id)).toEqual([id])
        expect(store.deliveryOf(id)).toBe('sending')
    })

    it('keeps the queued messages when the deletion fails', async () => {
        const store = await freshStore()
        const id = store.addUserMessage('kept', 'c-1')
        deleteChatHistory.mockResolvedValueOnce(false)

        await store.clearHistory()

        expect(await store.handOver(id)).toBe(true)
        expect(store.messages.map((m) => m.id)).toEqual([id])
    })

    it('hands over nothing once the message is discarded', async () => {
        const store = await freshStore()
        const id = store.addUserMessage('discarded', 'c-1')
        store.removeMessage(id)

        expect(await store.handOver(id)).toBe(false)
    })
})

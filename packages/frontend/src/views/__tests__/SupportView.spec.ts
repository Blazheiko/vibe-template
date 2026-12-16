import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import SupportView from '../SupportView.vue'
import en from '../../locales/en'
import { useSupportStore } from '@/stores/support'
import { useEventBus } from '@/utils/event-bus'
import { WsDeliveryUnknownError } from '@/utils/websocket-types'
import { at } from '../../__tests__/at'

// feat-152 (review 2026-11-10, M11): the "answer in progress" state used to end only with the
// answer's own events. A dropped socket aborts the stream on the server, so no event comes;
// and leaving the page removes the listeners while the streamed text stays in the store.

const connection = vi.hoisted(() => ({
    websocketApi: vi.fn(),
    isConnected: undefined as unknown as { value: boolean },
}))
vi.mock('@/composables/useWebSocketConnection', () => ({
    useWebSocketConnection: () => ({
        websocketApi: connection.websocketApi,
        isConnected: connection.isConnected,
    }),
}))

const supportApi = vi.hoisted(() => ({ getChatHistory: vi.fn(), deleteChatHistory: vi.fn() }))
vi.mock('@/modules/support/api', () => ({ INVALID_HISTORY_CURSOR: 'invalid_cursor', supportApi }))

const message = (id: string, role: 'user' | 'assistant', content: string) => ({
    id,
    role,
    content,
    screenshots: null,
    createdAt: '2026-11-10T10:00:00.000Z',
})

const GREETING = message('1', 'assistant', 'Hello, how can we help?')

/** The last message sent over the socket as the history returns it once stored: with its id. */
const storedLastSent = (id: string) => {
    const sent = connection.websocketApi.mock.lastCall?.[1] as {
        message: string
        clientMessageId: string
    }
    return { ...message(id, 'user', sent.message), clientMessageId: sent.clientMessageId }
}

const mountView = () =>
    mount(SupportView, {
        global: {
            plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
        },
    })

const textarea = (wrapper: ReturnType<typeof mountView>) => wrapper.get('textarea.support-input')

/** Types a message and sends it; the server accepts it (the answer comes as events). */
const send = async (wrapper: ReturnType<typeof mountView>, text: string): Promise<void> => {
    await textarea(wrapper).setValue(text)
    await wrapper.get('button.support-send-btn').trigger('click')
    await flushPromises()
}

beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    connection.isConnected = ref(true)
    connection.websocketApi.mockResolvedValue({ status: 'ok' })
    supportApi.getChatHistory.mockResolvedValue({ messages: [GREETING], nextCursor: null })
})

describe('SupportView: the connection drops while an answer is awaited', () => {
    it('lets the user type again and drops the partial answer', async () => {
        const wrapper = mountView()
        await flushPromises()
        await send(wrapper, 'My invoice is wrong')
        useEventBus().emit('support_chat_token', { token: 'Let me ' })
        await flushPromises()
        expect(textarea(wrapper).attributes('disabled')).toBeDefined()
        expect(useSupportStore().isStreaming).toBe(true)

        connection.isConnected.value = false
        await flushPromises()

        expect(textarea(wrapper).attributes('disabled')).toBeUndefined()
        expect(useSupportStore().isStreaming).toBe(false)
        expect(useSupportStore().streamingContent).toBe('')
        expect(wrapper.text()).toContain('connection was lost')
    })

    it('reloads the conversation when the connection is back: the message is there once', async () => {
        const wrapper = mountView()
        await flushPromises()
        await send(wrapper, 'My invoice is wrong')
        connection.isConnected.value = false
        await flushPromises()
        supportApi.getChatHistory.mockResolvedValue({
            messages: [
                GREETING,
                storedLastSent('2'),
                message('3', 'assistant', 'Let me check that invoice.'),
            ],
            nextCursor: null,
        })
        const loadsBefore = supportApi.getChatHistory.mock.calls.length

        connection.isConnected.value = true
        await flushPromises()

        expect(supportApi.getChatHistory.mock.calls.length).toBe(loadsBefore + 1)
        const shown = useSupportStore().messages
        expect(shown.filter((m) => m.content === 'My invoice is wrong')).toHaveLength(1)
        expect(shown.map((m) => m.content)).toContain('Let me check that invoice.')
        expect(wrapper.text()).not.toContain('connection was lost')
    })

    it('does nothing when the connection drops with no answer awaited', async () => {
        const wrapper = mountView()
        await flushPromises()
        const loadsBefore = supportApi.getChatHistory.mock.calls.length

        connection.isConnected.value = false
        await flushPromises()
        connection.isConnected.value = true
        await flushPromises()

        expect(supportApi.getChatHistory.mock.calls.length).toBe(loadsBefore)
        expect(wrapper.text()).not.toContain('connection was lost')
    })
})

describe('SupportView: the page is left while an answer is streamed', () => {
    it('leaves no partial answer behind, and the next visit reads the conversation again', async () => {
        const wrapper = mountView()
        await flushPromises()
        await send(wrapper, 'My invoice is wrong')
        useEventBus().emit('support_chat_token', { token: 'Let me ' })
        await flushPromises()

        wrapper.unmount()

        expect(useSupportStore().isStreaming).toBe(false)
        expect(useSupportStore().streamingContent).toBe('')

        // The answer went on without this page: what the server stored is the truth.
        const loadsBefore = supportApi.getChatHistory.mock.calls.length
        const again = mountView()
        await flushPromises()
        expect(supportApi.getChatHistory.mock.calls.length).toBe(loadsBefore + 1)

        useEventBus().emit('support_chat_token', { token: 'A new answer' })
        await flushPromises()
        expect(useSupportStore().streamingContent).toBe('A new answer')
        again.unmount()
    })

    it('keeps the cached conversation when the page is left with nothing in flight', async () => {
        const wrapper = mountView()
        await flushPromises()
        wrapper.unmount()
        const loadsBefore = supportApi.getChatHistory.mock.calls.length

        const again = mountView()
        await flushPromises()

        expect(supportApi.getChatHistory.mock.calls.length).toBe(loadsBefore)
        again.unmount()
    })
})

describe('SupportView: an answer that completes', () => {
    it('ends the wait and shows the answer, as before', async () => {
        const wrapper = mountView()
        await flushPromises()
        await send(wrapper, 'My invoice is wrong')
        useEventBus().emit('support_chat_token', { token: 'Let me check.' })
        useEventBus().emit('support_chat_complete', { content: 'Let me check.', screenshots: [] })
        await flushPromises()

        expect(textarea(wrapper).attributes('disabled')).toBeUndefined()
        expect(useSupportStore().messages.map((m) => m.content)).toEqual([
            'Hello, how can we help?',
            'My invoice is wrong',
            'Let me check.',
        ])
    })
})

// feat-300 (story 61): the page header, skeletons while the history loads, an empty state.
describe('SupportView: the page', () => {
    it('has the page header as its one h1, with "clear history" as its action', async () => {
        const wrapper = mountView()
        await flushPromises()
        const h1 = wrapper.findAll('h1')
        expect(h1).toHaveLength(1)
        expect(at(h1, 0).text()).toBe('Support')
        expect(wrapper.find('.ui-page-header button[title="Clear history"]').exists()).toBe(true)
    })

    it('shows skeleton messages while the history loads, then the conversation', async () => {
        let answer: (value: unknown) => void = () => undefined
        supportApi.getChatHistory.mockReturnValue(new Promise((resolve) => (answer = resolve)))
        const wrapper = mountView()
        await flushPromises()

        const loading = wrapper.get('[data-testid="support-loading"]')
        expect(loading.attributes('role')).toBe('status')
        expect(loading.attributes('aria-busy')).toBe('true')
        expect(loading.text()).toBe('Loading history...')
        expect(loading.findAll('.ui-skeleton').length).toBeGreaterThan(0)

        answer({ messages: [GREETING], nextCursor: null })
        await flushPromises()
        expect(wrapper.find('[data-testid="support-loading"]').exists()).toBe(false)
        expect(wrapper.text()).toContain('Hello, how can we help?')
    })

    it('an empty history is an empty state with a level-2 heading and the start action', async () => {
        supportApi.getChatHistory.mockResolvedValue({ messages: [], nextCursor: null })
        const wrapper = mountView()
        await flushPromises()
        const empty = wrapper.get('[data-testid="support-empty"]')
        expect(empty.get('h2').text()).toBe('How can we help?')
        expect(empty.get('button').text()).toBe('Start support chat')
    })
})

// A history read replaces what is shown. A message sent while it is in flight must not
// be dropped by it, and the input stays usable (disabling it took the focus away mid-typing when
// a reconnect read the conversation again).
describe('SupportView: while the history loads', () => {
    it('the input stays usable; a message sent meanwhile goes after the history, and stays', async () => {
        let answer!: (value: unknown) => void
        supportApi.getChatHistory.mockReturnValue(
            new Promise((resolve) => {
                answer = resolve
            }),
        )
        const wrapper = mountView()
        await flushPromises()
        expect(wrapper.find('[data-testid="support-loading"]').exists()).toBe(true)
        expect(textarea(wrapper).attributes('disabled')).toBeUndefined()

        await send(wrapper, 'Hello')
        expect(useSupportStore().messages.map((m) => m.content)).toEqual(['Hello'])
        // Not sent yet: the history might not have it, or might have it twice.
        expect(connection.websocketApi).not.toHaveBeenCalled()

        answer({ messages: [GREETING], nextCursor: null })
        await flushPromises()
        expect(useSupportStore().messages.map((m) => m.content)).toEqual([
            GREETING.content,
            'Hello',
        ])
        expect(connection.websocketApi).toHaveBeenCalledOnce()
        expect(connection.websocketApi.mock.lastCall?.[1]).toMatchObject({ message: 'Hello' })
    })

    it('a history read waits for a message whose send is not answered yet', async () => {
        const wrapper = mountView()
        await flushPromises()
        let accept!: (value: unknown) => void
        connection.websocketApi.mockReturnValueOnce(
            new Promise((resolve) => {
                accept = resolve
            }),
        )
        await send(wrapper, 'My invoice is wrong')
        const loadsBefore = supportApi.getChatHistory.mock.calls.length

        // A reload (a reconnect, a cut-off answer) while the message is on its way.
        const reload = useSupportStore().loadHistory()
        await flushPromises()
        expect(supportApi.getChatHistory.mock.calls.length).toBe(loadsBefore)
        expect(useSupportStore().messages.map((m) => m.content)).toContain('My invoice is wrong')

        supportApi.getChatHistory.mockResolvedValue({
            messages: [GREETING, storedLastSent('2')],
            nextCursor: null,
        })
        accept({ status: 'ok' })
        await reload
        await flushPromises()
        expect(supportApi.getChatHistory.mock.calls.length).toBe(loadsBefore + 1)
        const shown = useSupportStore().messages
        expect(shown.filter((m) => m.content === 'My invoice is wrong')).toHaveLength(1)
    })

    // Second review of feat-306: the reconnect read used to wait for the message, and the
    // message for that read: neither ever went.
    it('a reconnect while a message waits for the history read: both go on', async () => {
        let answer!: (value: unknown) => void
        supportApi.getChatHistory.mockReturnValueOnce(
            new Promise((resolve) => {
                answer = resolve
            }),
        )
        const wrapper = mountView()
        await flushPromises()
        await send(wrapper, 'Hello')

        connection.isConnected.value = false
        await flushPromises()
        connection.isConnected.value = true
        await flushPromises()
        answer({ messages: [GREETING], nextCursor: null })
        await flushPromises()

        expect(connection.websocketApi).toHaveBeenCalledOnce()
        expect(connection.websocketApi.mock.lastCall?.[1]).toMatchObject({ message: 'Hello' })
        expect(useSupportStore().isLoadingHistory).toBe(false)
        expect(useSupportStore().messages.map((m) => m.content)).toEqual([
            GREETING.content,
            'Hello',
        ])
    })
})

// The server answers `ok` and stores the message in the background: a read in that window does
// not have it yet, and must not drop it.
describe('SupportView: an accepted message not stored yet', () => {
    it('stays, unmarked, until the history has it, and is then shown once', async () => {
        const wrapper = mountView()
        await flushPromises()
        await send(wrapper, 'My invoice is wrong')
        const { clientMessageId } = connection.websocketApi.mock.lastCall?.[1] as {
            clientMessageId: string
        }

        await useSupportStore().loadHistory()
        await flushPromises()
        const shown = () =>
            useSupportStore().messages.filter((m) => m.content === 'My invoice is wrong')
        expect(shown()).toHaveLength(1)
        expect(wrapper.find('[data-testid="support-unconfirmed"]').exists()).toBe(false)
        expect(wrapper.find('.support-message.unconfirmed').exists()).toBe(false)

        supportApi.getChatHistory.mockResolvedValue({
            messages: [
                GREETING,
                { ...message('2', 'user', 'My invoice is wrong'), clientMessageId },
            ],
            nextCursor: null,
        })
        await useSupportStore().loadHistory()
        await flushPromises()
        expect(shown()).toHaveLength(1)
        expect(useSupportStore().messages.map((m) => m.id)).toEqual(['1', '2'])
    })
})

describe('SupportView: a message whose delivery is not confirmed', () => {
    const lostAnswers = async (wrapper: ReturnType<typeof mountView>, text: string) => {
        connection.websocketApi.mockRejectedValue(new WsDeliveryUnknownError('Request timeout'))
        await send(wrapper, text)
        const payload = connection.websocketApi.mock.lastCall?.[1] as { clientMessageId: string }
        return payload.clientMessageId
    }
    const shownTimes = (text: string) =>
        useSupportStore().messages.filter((m) => m.content === text).length

    it('stays, marked, when the history read after it does not have it yet', async () => {
        const wrapper = mountView()
        await flushPromises()
        await lostAnswers(wrapper, 'My invoice is wrong')
        expect(textarea(wrapper).attributes('disabled')).toBeUndefined()

        // The reconnect read comes before the server stored the message.
        await useSupportStore().loadHistory()
        await flushPromises()

        expect(shownTimes('My invoice is wrong')).toBe(1)
        expect(wrapper.find('[data-testid="support-unconfirmed"]').exists()).toBe(true)
    })

    it('is replaced by the stored one once the history has it', async () => {
        const wrapper = mountView()
        await flushPromises()
        const clientMessageId = await lostAnswers(wrapper, 'My invoice is wrong')

        supportApi.getChatHistory.mockResolvedValue({
            messages: [
                GREETING,
                { ...message('2', 'user', 'My invoice is wrong'), clientMessageId },
            ],
            nextCursor: null,
        })
        await useSupportStore().loadHistory()
        await flushPromises()

        expect(shownTimes('My invoice is wrong')).toBe(1)
        expect(useSupportStore().messages.map((m) => m.id)).toEqual(['1', '2'])
        expect(wrapper.find('[data-testid="support-unconfirmed"]').exists()).toBe(false)
    })

    it('"send again" sends the same message under the same id', async () => {
        const wrapper = mountView()
        await flushPromises()
        const clientMessageId = await lostAnswers(wrapper, 'My invoice is wrong')
        connection.websocketApi.mockResolvedValue({ status: 'ok' })

        await wrapper.get('[data-testid="support-unconfirmed-retry"]').trigger('click')
        await flushPromises()

        expect(connection.websocketApi.mock.lastCall?.[1]).toMatchObject({
            message: 'My invoice is wrong',
            clientMessageId,
        })
        expect(wrapper.find('[data-testid="support-unconfirmed"]').exists()).toBe(false)
        expect(shownTimes('My invoice is wrong')).toBe(1)
    })

    it('"discard" takes it out of the conversation', async () => {
        const wrapper = mountView()
        await flushPromises()
        await lostAnswers(wrapper, 'My invoice is wrong')

        await wrapper.get('[data-testid="support-unconfirmed-discard"]').trigger('click')
        await flushPromises()

        expect(shownTimes('My invoice is wrong')).toBe(0)
        expect(wrapper.find('[data-testid="support-unconfirmed"]').exists()).toBe(false)
    })
})

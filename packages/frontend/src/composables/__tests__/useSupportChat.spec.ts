import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'

import en from '../../locales/en'
import { useSupportStore } from '@/stores/support'
import { useEventBus } from '@/utils/event-bus'
import { useSupportChat } from '../useSupportChat'

// The conversation logic on its own, without SupportView's markup (the view's own
// spec, SupportView.spec.ts, keeps the user-facing flows).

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
    createdAt: '2026-11-20T10:00:00.000Z',
})

// Every host is unmounted after its test: a mounted one keeps its event-bus listeners.
const hosts: { unmount: () => void }[] = []
afterEach(() => {
    while (hosts.length > 0) hosts.pop()?.unmount()
})

function host() {
    let chat!: ReturnType<typeof useSupportChat>
    const wrapper = mount(
        defineComponent({
            setup() {
                chat = useSupportChat(ref<HTMLElement | null>(null))
                return () => h('div')
            },
        }),
        { global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] } },
    )
    hosts.push(wrapper)
    return { wrapper, chat: () => chat }
}

beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    connection.isConnected = ref(true)
    connection.websocketApi.mockResolvedValue({ status: 'ok' })
    supportApi.getChatHistory.mockResolvedValue({
        messages: [message('1', 'assistant', 'Hello')],
        nextCursor: null,
    })
})

describe('useSupportChat', () => {
    it('loads the history on mount; an empty one is the empty state', async () => {
        supportApi.getChatHistory.mockResolvedValue({ messages: [], nextCursor: null })
        const { chat } = host()
        await flushPromises()
        expect(supportApi.getChatHistory).toHaveBeenCalledOnce()
        expect(chat().isEmptyState.value).toBe(true)
    })

    it('sends the typed text, then follows the answer it is waiting for', async () => {
        const { chat } = host()
        await flushPromises()
        chat().textInput.value = 'My invoice'
        await chat().sendMessage()
        await flushPromises()
        expect(chat().textInput.value).toBe('')
        expect(chat().isSending.value).toBe(true)

        // An answer to another request is ignored; its own events end the wait.
        useEventBus().emit('support_chat_token', { token: 'x', clientMessageId: 'other' })
        expect(useSupportStore().streamingContent).toBe('')
        const sent = connection.websocketApi.mock.lastCall?.[1] as { clientMessageId: string }
        useEventBus().emit('support_chat_token', {
            token: 'Hi',
            clientMessageId: sent.clientMessageId,
        })
        useEventBus().emit('support_chat_complete', {
            content: 'Hi there',
            screenshots: [],
            clientMessageId: sent.clientMessageId,
        })
        await flushPromises()
        expect(chat().isSending.value).toBe(false)
        expect(chat().displayMessages.value[chat().displayMessages.value.length - 1]?.content).toBe(
            'Hi there',
        )
    })

    it('Enter sends, Shift+Enter does not', async () => {
        const { chat } = host()
        await flushPromises()
        chat().textInput.value = 'Line'
        const shifted = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true })
        chat().handleKeydown(shifted)
        expect(chat().textInput.value).toBe('Line')
        chat().handleKeydown(new KeyboardEvent('keydown', { key: 'Enter' }))
        await flushPromises()
        expect(chat().textInput.value).toBe('')
    })

    it('stops listening and drops a partial answer when the page goes', async () => {
        const { wrapper, chat } = host()
        await flushPromises()
        chat().textInput.value = 'Question'
        await chat().sendMessage()
        await flushPromises()
        const sent = connection.websocketApi.mock.lastCall?.[1] as { clientMessageId: string }
        useEventBus().emit('support_chat_token', {
            token: 'Par',
            clientMessageId: sent.clientMessageId,
        })
        expect(useSupportStore().isStreaming).toBe(true)

        wrapper.unmount()
        hosts.pop()

        expect(useSupportStore().isStreaming).toBe(false)
        useEventBus().emit('support_chat_token', {
            token: 'tial',
            clientMessageId: sent.clientMessageId,
        })
        expect(useSupportStore().streamingContent).toBe('')
    })
})

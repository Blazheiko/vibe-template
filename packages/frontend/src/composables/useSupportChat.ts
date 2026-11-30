import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSupportStore } from '@/stores/support'
import { useEventBus } from '@/utils/event-bus'
import { supportWsContracts } from 'shared/contracts'
import { callWs } from '@/utils/ws-client'
import { useWebSocketConnection } from '@/composables/useWebSocketConnection'
import { supportLanguage } from '@/composables/useLocale'
import { getResponseMessage } from '@/utils/response-normalizer'
import { isEventForRequest, newClientMessageId, sendUntilAnswered } from '@/utils/support-send'

/**
 * feat-287: the support conversation of SupportView — opening the chat, sending a message and
 * following its streamed answer over the WebSocket, the history and its earlier pages, a lost
 * connection. The view keeps only the markup.
 *
 * @param chatContainer the scrolled list of messages (kept at the bottom, and in place when an
 *   earlier page is put in front)
 */
export function useSupportChat(chatContainer: Ref<HTMLElement | null>) {
    const { t } = useI18n()
    const store = useSupportStore()
    const eventBus = useEventBus()
    const { isConnected } = useWebSocketConnection()

    const textInput = ref('')
    const isSending = ref(false)
    const isOpeningChat = ref(false)
    const sessionReady = ref(false)
    // The id of the message whose answer is awaited. The events of the answer carry it, so an
    // event of an older answer (one that ran past its lock) does not end the current one.
    const activeMessageId = ref<string | undefined>(undefined)

    const displayMessages = computed(() => store.messages)

    const streamingText = computed(() => store.streamingContent)
    const isStreaming = computed(() => store.isStreaming)
    const isEmptyState = computed(
        () => displayMessages.value.length === 0 && !isStreaming.value && !store.isLoadingHistory,
    )

    function scrollToBottom(): void {
        void nextTick(() => {
            if (chatContainer.value) {
                chatContainer.value.scrollTop = chatContainer.value.scrollHeight
            }
        })
    }

    function onSupportChatToken(data: { token: string; clientMessageId?: string }): void {
        if (!isEventForRequest(activeMessageId.value, data.clientMessageId)) return
        store.appendToken(data.token)
        scrollToBottom()
    }

    function onSupportChatComplete(data: {
        content: string
        screenshots: string[]
        clientMessageId?: string
    }): void {
        if (!isEventForRequest(activeMessageId.value, data.clientMessageId)) return
        // Only the end of the awaited answer ends the wait; the greeting has no id.
        if (data.clientMessageId !== undefined) activeMessageId.value = undefined
        store.completeStreaming(data.content, data.screenshots)
        sessionReady.value = true
        isSending.value = false
        scrollToBottom()
    }

    function onSupportChatError(data: {
        message: string
        code?: string
        clientMessageId?: string
    }): void {
        if (!isEventForRequest(activeMessageId.value, data.clientMessageId)) return
        // Only the end of the awaited answer ends the wait; the greeting has no id.
        if (data.clientMessageId !== undefined) activeMessageId.value = undefined
        store.completeStreaming('')
        isSending.value = false
        if (data.code === 'message_already_received') {
            // The server already had this message (a resend after a lost answer): not a failure.
            // Its answer, if any, is in the history.
            void store.loadHistory()
            return
        }
        store.setError(data.message)
        // The answer was cut off (its lock was lost): what is stored is the truth.
        if (data.code === 'chat_interrupted') void store.loadHistory()
    }

    // feat-152: an answer in progress ends with its own events, and a dropped connection sends
    // none: the server aborts the stream when the socket closes. Without this the input stayed
    // disabled and the typing indicator stayed on until the page was left.
    const reloadWhenConnected = ref(false)

    watch(isConnected, (connected) => {
        if (!connected) {
            if (!isSending.value && !store.isStreaming) return
            isSending.value = false
            store.abandonStreaming()
            store.setError(t('support.connectionLost'))
            reloadWhenConnected.value = true
            return
        }
        if (!reloadWhenConnected.value) return
        // Back online: the message is stored once whatever was shown here, and the answer is
        // there if the server finished it.
        reloadWhenConnected.value = false
        store.setError(null)
        void store.loadHistory().then(scrollToBottom)
    })

    async function openChat(): Promise<boolean> {
        if (isOpeningChat.value) return false

        isOpeningChat.value = true
        store.setError(null)

        try {
            await callWs(supportWsContracts.openChat, { language: supportLanguage() })
            sessionReady.value = true
            return true
        } catch (error) {
            sessionReady.value = false
            store.setError(getResponseMessage(error, 'Failed to open support chat'))
            return false
        } finally {
            isOpeningChat.value = false
        }
    }

    async function ensureSessionReady(): Promise<boolean> {
        // A message of this page not sent yet is not a conversation the server has.
        if (sessionReady.value || store.messages.some((m) => !store.isUnsent(m.id))) {
            sessionReady.value = true
            return true
        }

        return await openChat()
    }

    async function sendMessage(textOverride?: string): Promise<void> {
        const text = (textOverride ?? textInput.value).trim()
        if (!text || isSending.value) return

        // feat-306: the message is shown at once; a history read in flight keeps it, and it is
        // sent after that read (sent before, the read might or might not have it).
        const optimisticId = store.addUserMessage(text)
        textInput.value = ''
        isSending.value = true
        store.setError(null)
        scrollToBottom()
        await store.whenHistoryLoaded()

        const ready = await ensureSessionReady()
        if (!ready) {
            store.removeMessage(optimisticId)
            textInput.value = text
            isSending.value = false
            return
        }

        const clientMessageId = newClientMessageId()
        activeMessageId.value = clientMessageId

        // A lost answer is answered by sending the same request again: the id makes it safe.
        const result = await sendUntilAnswered(() =>
            callWs(supportWsContracts.chat, {
                message: text,
                language: supportLanguage(),
                clientMessageId,
            }),
        )
        if (result.kind !== 'refused') store.settleMessage(optimisticId)
        if (result.kind === 'accepted') return

        isSending.value = false
        if (result.kind === 'unconfirmed') {
            // The message may be stored, or still be stored a moment later: it stays in the
            // conversation, and the text is not put back (that would invite a duplicate). The
            // events of its answer, if it was accepted, still arrive under its id.
            store.setError(
                'Could not confirm that the message was delivered. Check the conversation before sending it again.',
            )
            return
        }
        // The server refused the message (too frequent, the previous answer is still being
        // written, too long), or it could not be sent at all: nothing was stored, so the text
        // goes back into the input for another try.
        activeMessageId.value = undefined
        store.removeMessage(optimisticId)
        textInput.value = text
        store.setError(getResponseMessage(result.error, 'Failed to send message'))
    }

    // The earlier page is put in front of what is shown; the view keeps looking at the same
    // message instead of jumping to the top of the new content.
    async function showEarlier(): Promise<void> {
        const container = chatContainer.value
        const heightBefore = container?.scrollHeight ?? 0
        const added = await store.loadEarlier()
        if (added === 0 || container === null) return
        await nextTick()
        container.scrollTop += container.scrollHeight - heightBefore
    }

    function handleKeydown(event: KeyboardEvent): void {
        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            void sendMessage()
        }
    }

    async function clearHistory(): Promise<void> {
        await store.clearHistory()
        sessionReady.value = false
    }

    onMounted(async () => {
        eventBus.on('support_chat_token', onSupportChatToken)
        eventBus.on('support_chat_complete', onSupportChatComplete)
        eventBus.on('support_chat_error', onSupportChatError)

        await store.ensureSupportHistoryLoaded()
        sessionReady.value = store.messages.length > 0
        scrollToBottom()
    })

    onUnmounted(() => {
        // The rest of the answer would arrive with nobody listening: no frozen partial text is
        // left in the store, and the next visit reads the conversation again (feat-152).
        if (isSending.value || store.isStreaming) store.abandonStreaming()
        eventBus.off('support_chat_token', onSupportChatToken)
        eventBus.off('support_chat_complete', onSupportChatComplete)
        eventBus.off('support_chat_error', onSupportChatError)
    })

    return {
        store,
        textInput,
        isSending,
        isOpeningChat,
        displayMessages,
        streamingText,
        isStreaming,
        isEmptyState,
        openChat,
        sendMessage,
        showEarlier,
        handleKeydown,
        clearHistory,
    }
}

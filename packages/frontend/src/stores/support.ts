import { defineStore } from 'pinia'
import { toIsoDateTime, type Cursor } from 'shared/brand'
import { computed, reactive, ref } from 'vue'
import { INVALID_HISTORY_CURSOR, supportApi } from '@/modules/support/api'
import type { SupportChatMessage } from '@/modules/support/api'
import { createResource, isAbortError } from '@/utils/resource-state'

export type { SupportChatMessage }

/** Where the send of a message added here is. */
export type LocalDeliveryState = 'queued' | 'sending' | 'accepted' | 'unconfirmed'

interface LocalSend {
    /** Settles when the send handed over is answered; null while none is on its way. */
    settled: Promise<void> | null
    settle: () => void
}

export const useSupportStore = defineStore('support', () => {
    const messages = ref<SupportChatMessage[]>([])
    const isLoading = ref(false)
    const isLoadingHistory = ref(false)
    const streamingContent = ref('')
    const isStreaming = ref(false)
    const historyResource = createResource(30_000)
    const error = ref<string | null>(null)
    // The cursor of the messages older than the ones shown ("show earlier"); null: none.
    const historyCursor = ref<Cursor | null>(null)
    const hasMoreHistory = computed(() => historyCursor.value !== null)
    const isLoadingEarlier = ref(false)
    // Messages added here before the server has seen them get their own id: a timestamp
    // is not one (two messages within a millisecond), and the id is what takes one back.
    let localMessageCounter = 0
    const nextLocalId = (): string => `local-${String(++localMessageCounter)}`
    // The user's messages added here and not yet seen in a history read, by local id.
    // A message is `queued` until it is handed to the WebSocket, `sending` until that send is
    // answered, then `accepted` (the server answered `ok` and stores it in the background) or
    // `unconfirmed` when no answer came (it may be stored, or stored a moment later). A history
    // read replaces the list: it waits for the `sending` ones only (the server has them then, or
    // never will), and keeps the others after the server list until the history has their
    // `clientMessageId`. A send waits for the read in flight before it is handed over, and a read
    // never waits for a message not handed over: no cycle.
    const delivery = reactive(new Map<string, LocalDeliveryState>())
    const localSends = new Map<string, LocalSend>()
    // The history read in flight, if any.
    let historyLoad: Promise<void> | null = null
    // The deletion of the history in flight, if any. A send waits for it too: a message
    // added before the deletion goes with the history, one added while it runs is sent after it.
    let clearing: Promise<void> | null = null

    function markHistoryLoaded(): void {
        historyResource.state.isLoaded = true
        historyResource.state.isStale = false
        historyResource.state.loadedAt = Date.now()
    }

    async function runHistoryLoad(force: boolean): Promise<void> {
        const load = readHistory(force)
        historyLoad = load
        try {
            await load
        } finally {
            if (historyLoad === load) historyLoad = null
        }
    }

    async function readHistory(force: boolean): Promise<void> {
        try {
            isLoadingHistory.value = true
            error.value = null
            // Only the sends on their way: a queued one waits for this read, not the reverse.
            await Promise.all(
                [...localSends.values()].flatMap((send) =>
                    send.settled === null ? [] : [send.settled],
                ),
            )
            await historyResource.ensureLoaded(
                async ({ signal, isAborted }) => {
                    const history = await supportApi.getChatHistory({ signal })
                    if (isAborted()) {
                        throw new DOMException('The operation was aborted.', 'AbortError')
                    }
                    // A failed read is not an empty conversation: keep what is shown. The
                    // latest page sends no cursor, so an invalid cursor is a failure here too.
                    if (history === null || history === INVALID_HISTORY_CURSOR) {
                        throw new Error('Failed to load history')
                    }
                    messages.value = [...history.messages, ...keptLocal(history.messages)]
                    historyCursor.value = history.nextCursor
                },
                { force },
            )
        } catch (caughtError) {
            if (isAbortError(caughtError)) {
                return
            }
            const nextError =
                caughtError instanceof Error ? caughtError.message : 'Failed to load history'
            historyResource.state.error = nextError
            error.value = nextError
        } finally {
            isLoadingHistory.value = false
        }
    }

    /**
     * The local messages a history read keeps: those it does not have under their client id.
     * One it has is stored: it is shown as the server's, and no longer tracked here.
     */
    function keptLocal(history: readonly SupportChatMessage[]): SupportChatMessage[] {
        const stored = new Set(
            history.map((m) => m.clientMessageId).filter((id) => id !== undefined),
        )
        return messages.value.filter((m) => {
            if (!localSends.has(m.id)) return false
            if (m.clientMessageId === undefined || !stored.has(m.clientMessageId)) return true
            forget(m.id)
            return false
        })
    }

    /** Resolves when no history read and no deletion is in flight (at once when none is). */
    async function whenHistoryLoaded(): Promise<void> {
        while (historyLoad !== null || clearing !== null) {
            await (historyLoad ?? clearing)
        }
    }

    /**
     * Hands a local message to the transport: after the read in flight (it might or might not
     * have the message otherwise), and in the same turn as the check, so no read starts between.
     * From here on a history read waits until `settleMessage` or `markUnconfirmed`. False when the
     * message is no longer tracked (discarded, or the conversation was cleared meanwhile).
     */
    async function handOver(id: string): Promise<boolean> {
        await whenHistoryLoaded()
        const send = localSends.get(id)
        if (send === undefined) return false
        let settle!: () => void
        send.settled = new Promise<void>((resolve) => {
            settle = resolve
        })
        send.settle = settle
        delivery.set(id, 'sending')
        return true
    }

    async function loadHistory(): Promise<void> {
        await runHistoryLoad(true)
    }

    async function ensureSupportHistoryLoaded(force = false): Promise<void> {
        await runHistoryLoad(force)
    }

    /**
     * Deletes the conversation. The local messages added before it go with it: a queued one is no longer handed over, so nothing is sent after the history is gone.
     * One added while the deletion runs stays and is sent after it.
     */
    async function clearHistory(): Promise<void> {
        const before = new Set(localSends.keys())
        const run = (async () => {
            // The deletion answers `status: 'ok'` (as the WS answers of the chat do); only the
            // history read is a cursor page with `status: 'success'`. Both pass the success check
            // of supportApi, which looks for an error answer, not for one status word.
            const ok = await supportApi.deleteChatHistory()
            if (!ok) return
            // A read in flight may have been answered before the deletion; its late
            // answer would bring the deleted messages back. It is dropped (it ends as aborted).
            historyResource.state.abortController?.abort()
            for (const id of before) forget(id)
            messages.value = messages.value.filter((m) => localSends.has(m.id))
            historyCursor.value = null
            streamingContent.value = ''
            isStreaming.value = false
            markHistoryLoaded()
        })()
        clearing = run
        try {
            await run
        } finally {
            if (clearing === run) clearing = null
        }
    }

    /**
     * Fetches the page before the oldest message shown and puts it in front. Returns how
     * many messages were added (0: nothing earlier, a page already loading, or a failure,
     * which is shown as the error and leaves the conversation as it was). A cursor the server
     * no longer reads (a release in between) reads the latest page again instead.
     */
    async function loadEarlier(): Promise<number> {
        const cursor = historyCursor.value
        if (cursor === null || isLoadingEarlier.value) return 0

        isLoadingEarlier.value = true
        try {
            const page = await supportApi.getChatHistory({ cursor })
            // The conversation was read again or cleared meanwhile: this answer belongs to an
            // older list, whatever it says.
            if (historyCursor.value !== cursor) return 0
            if (page === INVALID_HISTORY_CURSOR) {
                historyCursor.value = null
                await runHistoryLoad(true)
                return 0
            }
            if (page === null) {
                error.value = 'Failed to load earlier messages'
                return 0
            }
            const known = new Set(messages.value.map((m) => m.id))
            const fresh = page.messages.filter((m) => !known.has(m.id))
            messages.value = [...fresh, ...messages.value]
            historyCursor.value = page.nextCursor
            return fresh.length
        } catch (caughtError) {
            error.value =
                caughtError instanceof Error
                    ? caughtError.message
                    : 'Failed to load earlier messages'
            return 0
        } finally {
            isLoadingEarlier.value = false
        }
    }

    function appendToken(token: string): void {
        streamingContent.value += token
        isStreaming.value = true
    }

    function completeStreaming(content: string, screenshots: string[] = []): void {
        isStreaming.value = false
        if (content) {
            messages.value.push({
                id: nextLocalId(),
                role: 'assistant',
                content,
                screenshots: screenshots.length > 0 ? screenshots : null,
                createdAt: toIsoDateTime(new Date()),
            })
        }
        streamingContent.value = ''
    }

    /**
     * The answer in progress will not be finished here: the connection dropped (the server
     * aborts the stream and sends no closing event), or the page was left (its listeners are
     * gone). The partial text goes, and the conversation is read again on the next load: what
     * the server stored is the truth.
     */
    function abandonStreaming(): void {
        streamingContent.value = ''
        isStreaming.value = false
        historyResource.markStale()
    }

    /**
     * Adds the message optimistically (`queued`); the returned id hands it over (`handOver`),
     * takes it back (`removeMessage`), or tells how its send ended (`settleMessage`,
     * `markUnconfirmed`). Until the history has it under `clientMessageId`, a read keeps it.
     */
    function addUserMessage(text: string, clientMessageId?: string): string {
        const id = nextLocalId()
        localSends.set(id, { settled: null, settle: () => undefined })
        delivery.set(id, 'queued')
        messages.value.push({
            id,
            role: 'user',
            content: text,
            screenshots: null,
            createdAt: toIsoDateTime(new Date()),
            ...(clientMessageId === undefined ? {} : { clientMessageId }),
        })
        return id
    }

    /** Stops tracking a local message; a read waiting for its send goes on. */
    function forget(id: string): void {
        const send = localSends.get(id)
        if (send === undefined) return
        send.settle()
        localSends.delete(id)
        delivery.delete(id)
    }

    /**
     * Takes back a message added here: the server refused it, or the user discarded one whose
     * delivery was not confirmed. By id, not by position: the greeting may have completed after
     * it and before the refusal arrived.
     */
    function removeMessage(id: string): void {
        forget(id)
        const index = messages.value.findIndex((m) => m.id === id)
        if (index !== -1) messages.value.splice(index, 1)
    }

    /** Ends the send of a message handed over; a read keeps it until it has its client id. */
    function endSend(id: string, state: 'accepted' | 'unconfirmed'): void {
        const send = localSends.get(id)
        if (send === undefined) return
        send.settle()
        send.settled = null
        delivery.set(id, state)
    }

    /**
     * The server accepted the message (`ok`). It stores it in the background after answering,
     * so a read in that window may not have it yet: the message stays until a read has it.
     */
    function settleMessage(id: string): void {
        endSend(id, 'accepted')
    }

    /**
     * The send got no answer (a timeout, a dropped connection): the message may be stored, or
     * be stored a moment later. A read no longer waits for it, and keeps it until it has it.
     */
    function markUnconfirmed(id: string): void {
        endSend(id, 'unconfirmed')
    }

    /** Whether the message was added here and has not been seen in the history yet. */
    function isUnsent(id: string): boolean {
        return localSends.has(id)
    }

    /** Where the send of a message added here is; undefined for a stored message. */
    function deliveryOf(id: string): LocalDeliveryState | undefined {
        return delivery.get(id)
    }

    function setLoading(val: boolean): void {
        isLoading.value = val
    }

    function setError(msg: string | null): void {
        error.value = msg
    }

    function reset(): void {
        messages.value = []
        historyCursor.value = null
        isLoadingEarlier.value = false
        isLoading.value = false
        isLoadingHistory.value = false
        streamingContent.value = ''
        isStreaming.value = false
        error.value = null
        for (const id of [...localSends.keys()]) forget(id)
        historyResource.reset()
    }

    return {
        messages,
        isLoading,
        isLoadingHistory,
        hasMoreHistory,
        isLoadingEarlier,
        streamingContent,
        isStreaming,
        error,
        historyResource: historyResource.state,
        loadHistory,
        whenHistoryLoaded,
        ensureSupportHistoryLoaded,
        loadEarlier,
        clearHistory,
        appendToken,
        completeStreaming,
        abandonStreaming,
        addUserMessage,
        handOver,
        removeMessage,
        settleMessage,
        markUnconfirmed,
        isUnsent,
        deliveryOf,
        setLoading,
        setError,
        reset,
    }
})

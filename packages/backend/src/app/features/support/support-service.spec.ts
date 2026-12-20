import { Result } from 'better-result'
import { uid } from '../../../test-support/ids.js'
import { encodeCursor } from '#vendor/utils/db/keyset.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { classifyError } from '#vendor/utils/network/errors/classify-error.js'

import aiConfig from '#config/ai.js'
import { throttlePolicies } from '#config/throttle-policies.js'

const supportRepositoryMock = {
    findChatHistoryPage: vi.fn(),
    findRecentForContext: vi.fn(),
    hasChatHistory: vi.fn(),
    deleteAllChatHistory: vi.fn(),
    addChatMessage: vi.fn(),
    addUserMessageOnce: vi.fn(),
}

const supportEmbeddingServiceMock = {
    search: vi.fn(),
    isConfigured: vi.fn(() => true),
}

const supportLlmServiceMock = {
    openChatStream: vi.fn(),
    chatStream: vi.fn(),
    isConfigured: vi.fn((_stage: string) => true),
}

const supportQueryTranslationServiceMock = {
    translateToEnglish: vi.fn(),
    isConfigured: vi.fn(() => true),
}

const broadcastServiceMock = {
    broadcastMessageToUser: vi.fn(),
    broadcastMessageToUserConnection: vi.fn(),
}

const llmUsageServiceMock = {
    recordText: vi.fn(),
    textUsageRecorder: vi.fn((..._args: unknown[]) => vi.fn()),
}

const promptServiceMock = {
    get: vi.fn(() => ({ id: 'prompt-id' })),
    getMaxTokens: vi.fn<(type: string) => number | null>(() => null),
}

const reserveDailyTokensMock = vi.fn()

const loggerMock = {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
}

const userNotificationServiceMock = {
    supportReply: vi.fn(),
}

const consumeAuthThrottleMock = vi.fn()
const acquireSupportLockMock = vi.fn()

vi.mock('./support-repository.js', () => ({
    supportRepository: supportRepositoryMock,
}))

vi.mock('./support-embedding-service.js', () => ({
    supportEmbeddingService: supportEmbeddingServiceMock,
}))

vi.mock('./support-llm-service.js', () => ({
    supportLlmService: supportLlmServiceMock,
}))

vi.mock('./support-query-translation-service.js', () => ({
    supportQueryTranslationService: supportQueryTranslationServiceMock,
}))

vi.mock('#app/realtime/broadcast-service.js', () => ({
    broadcastService: broadcastServiceMock,
}))
// The stream goes to the asking connection while it is registered.
const registryMock = vi.hoisted(() => ({
    getConnection: vi.fn<() => object | undefined>(() => ({})),
}))
vi.mock('#app/realtime/ws-connection-registry.js', () => ({
    wsConnectionRegistry: registryMock,
}))

vi.mock('#app/modules/ai/usage/llm-usage-service.js', () => ({
    llmUsageService: llmUsageServiceMock,
}))

vi.mock('#app/features/prompts/prompt-service.js', () => ({
    promptService: promptServiceMock,
}))

vi.mock('#app/features/notifications/user-notification-service.js', () => ({
    userNotificationService: userNotificationServiceMock,
}))

vi.mock('#logger', () => ({
    default: loggerMock,
}))

vi.mock('#app/shared/auth/auth-throttle-service.js', () => ({
    consumeAuthThrottle: consumeAuthThrottleMock,
}))

vi.mock('#app/modules/ai/usage/llm-budget-service.js', () => ({
    reserveDailyTokens: reserveDailyTokensMock,
}))

vi.mock('./support-inflight-lock.js', () => ({
    acquireSupportLock: acquireSupportLockMock,
}))

// What a run needs from its admission, recording when the lock is released.
const admissionOf = (
    order: string[] = [],
    lostController = new AbortController(),
    { trackBegin = false } = {},
) => ({
    lost: lostController.signal,
    // The daily budget of the run: which calls started and what the provider reported.
    // `trackBegin` also writes the starts into `order`, to check them against the calls.
    budget: {
        begin: vi.fn((kind: string) => {
            if (trackBegin) order.push(`begin:${kind}`)
        }),
        record: vi.fn(),
    },
    release: vi.fn(() => {
        order.push('release')
        return Promise.resolve()
    }),
})

// The reservation the budget service hands out, recording the order of its calls.
const reservationOf = (order: string[] = []) => ({
    reserved: 1_000,
    begin: vi.fn(),
    record: vi.fn(),
    settle: vi.fn(() => {
        order.push('settle')
        return Promise.resolve()
    }),
})

// A lease that was lost: another answer may be running now (the cause is the lease, not a
// closed connection, so the run must say so instead of going quiet).
const lostLease = (): AbortController => {
    const controller = new AbortController()
    const lost = new Error('The support lock was lost')
    lost.name = 'SupportLockLostError'
    controller.abort(lost)
    return controller
}

async function loadSupportService() {
    return import('./support-service.js')
}

beforeEach(() => {
    supportRepositoryMock.addUserMessageOnce.mockResolvedValue({ stored: true, id: 900n })
    supportEmbeddingServiceMock.isConfigured.mockReturnValue(true)
    supportQueryTranslationServiceMock.isConfigured.mockReturnValue(true)
    supportLlmServiceMock.isConfigured.mockReturnValue(true)
    reserveDailyTokensMock.mockResolvedValue({ allowed: true, reservation: reservationOf() })
})

afterEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
})

describe('supportService', () => {
    describe('the chat history page (feat-063, D3)', () => {
        const row = (id: bigint, content: string) => ({
            id,
            role: 'assistant' as const,
            content,
            screenshots: ['1', '2'],
            createdAt: new Date('2026-05-08T10:00:00.000Z'),
        })

        it('returns a mapped page with no cursor when no older message exists', async () => {
            supportRepositoryMock.findChatHistoryPage.mockResolvedValue([row(1n, 'Hello')])

            const { supportService } = await loadSupportService()
            const result = await supportService.getChatHistory(uid(11), { limit: 50 })

            expect(Result.isOk(result) && result.value).toEqual({
                items: [
                    {
                        id: '1',
                        role: 'assistant',
                        content: 'Hello',
                        screenshots: ['1', '2'],
                        createdAt: '2026-05-08T10:00:00.000Z',
                    },
                ],
                nextCursor: null,
            })
        })

        it.each([[{ keys: ['1'] }], [['1', 2]], ['1']])(
            'reads a stored screenshots value of another shape (%j) as no screenshots',
            async (screenshots) => {
                supportRepositoryMock.findChatHistoryPage.mockResolvedValue([
                    { ...row(1n, 'Hello'), screenshots },
                ])

                const { supportService } = await loadSupportService()
                const result = await supportService.getChatHistory(uid(11), { limit: 50 })

                expect(Result.isOk(result) && result.value.items[0]?.screenshots).toBeNull()
            },
        )

        // The rows come newest first; the page is cut there, so the cursor names the oldest
        // message of the page, and only then turned oldest-first for display.
        it('cuts the page newest first and names its oldest message in the cursor', async () => {
            supportRepositoryMock.findChatHistoryPage.mockResolvedValue([
                row(9n, 'c'),
                row(8n, 'b'),
                row(7n, 'a'),
            ])

            const { supportService } = await loadSupportService()
            const result = await supportService.getChatHistory(uid(11), { limit: 2 })

            const page = Result.isOk(result) ? result.value : null
            expect(page?.items.map((item) => item.id)).toEqual(['8', '9'])
            expect(page?.nextCursor).toBe(encodeCursor('support-history.v1', ['8']))
        })

        // feat-306 (second review): the client keeps a message whose delivery it could not
        // confirm until the history has it under the id it gave it.
        it('gives a user message the client id it was sent with', async () => {
            supportRepositoryMock.findChatHistoryPage.mockResolvedValue([
                { ...row(2n, 'Hello'), clientMessageId: null },
                { ...row(1n, 'Hi'), role: 'user', screenshots: null, clientMessageId: 'c-1' },
            ])

            const { supportService } = await loadSupportService()
            const result = await supportService.getChatHistory(uid(11), { limit: 50 })

            const items = Result.isOk(result) ? result.value.items : []
            expect(items[0]?.clientMessageId).toBe('c-1')
            expect(items[1]).not.toHaveProperty('clientMessageId')
        })

        it('passes the position of the cursor and the page size to the repository', async () => {
            supportRepositoryMock.findChatHistoryPage.mockResolvedValue([])

            const { supportService } = await loadSupportService()
            await supportService.getChatHistory(uid(11), {
                cursor: encodeCursor('support-history.v1', ['812']),
                limit: 20,
            })
            await supportService.getChatHistory(uid(11), { limit: 50 })

            expect(supportRepositoryMock.findChatHistoryPage.mock.calls).toEqual([
                [11n, { after: 812n, limit: 20 }],
                [11n, { after: null, limit: 50 }],
            ])
        })

        it('answers a cursor it did not make with 400 invalid_cursor', async () => {
            const { supportService } = await loadSupportService()
            for (const cursor of [
                '812',
                '!!!',
                encodeCursor('support-history.v1', ['0']),
                // A notifications cursor holds an id too; it is not one of this list.
                encodeCursor('notifications.v1', ['812']),
            ]) {
                const result = await supportService.getChatHistory(uid(11), { cursor, limit: 20 })
                expect(Result.isError(result) && result.error).toMatchObject({
                    _tag: 'BadRequest',
                    reason: 'invalid_cursor',
                })
            }
            expect(supportRepositoryMock.findChatHistoryPage).not.toHaveBeenCalled()
        })

        it('never reads the whole history', async () => {
            supportRepositoryMock.findChatHistoryPage.mockResolvedValue([])

            const { supportService } = await loadSupportService()
            await supportService.getChatHistory(uid(11), { limit: 50 })

            expect(supportRepositoryMock.findRecentForContext).not.toHaveBeenCalled()
        })

        // ADR 0004: a repository failure propagates; the transport answers 500.
        it('lets a failure to read the page propagate', async () => {
            const dbError = new Error('db down')
            supportRepositoryMock.findChatHistoryPage.mockRejectedValue(dbError)

            const { supportService } = await loadSupportService()

            await expect(supportService.getChatHistory(uid(11), { limit: 50 })).rejects.toBe(
                dbError,
            )
        })
    })

    describe('the conversation the model is shown (feat-063, D3)', () => {
        it('is the last 20 messages, not the whole history', async () => {
            supportRepositoryMock.addChatMessage.mockResolvedValue(undefined)
            supportRepositoryMock.findRecentForContext.mockResolvedValue([])
            supportQueryTranslationServiceMock.translateToEnglish.mockResolvedValue('hello')
            supportEmbeddingServiceMock.search.mockResolvedValue([])
            supportLlmServiceMock.chatStream.mockImplementation(async function* () {
                yield 'a'
            })

            const { supportService } = await loadSupportService()
            await supportService.runChat(admissionOf(), uid(7), 'hello', 'conn-1')

            expect(supportRepositoryMock.findRecentForContext).toHaveBeenCalledWith(7n, 20)
            expect(supportRepositoryMock.findChatHistoryPage).not.toHaveBeenCalled()
        })
    })

    it('lets a failure to delete chat history propagate', async () => {
        const dbError = new Error('db down')
        supportRepositoryMock.deleteAllChatHistory.mockRejectedValue(dbError)

        const { supportService } = await loadSupportService()

        await expect(supportService.deleteChatHistory(uid(11))).rejects.toBe(dbError)
    })

    describe('cancellation when the WS connection closes (code-issues item 51)', () => {
        const abortingStream = async function* (): AsyncGenerator<string, void, undefined> {
            yield 'partial'
            throw new DOMException('closed', 'AbortError')
        }

        it('forwards the connection signal and does not report a closed connection as a failure', async () => {
            supportRepositoryMock.addChatMessage.mockResolvedValue(undefined)
            supportRepositoryMock.findRecentForContext.mockResolvedValue([])
            supportQueryTranslationServiceMock.translateToEnglish.mockResolvedValue('hello')
            supportEmbeddingServiceMock.search.mockResolvedValue([])
            supportLlmServiceMock.chatStream.mockImplementation(abortingStream)
            const controller = new AbortController()

            const { supportService } = await loadSupportService()
            await supportService.runChat(
                admissionOf(),
                uid(7),
                'hello',
                'conn-1',
                controller.signal,
            )

            // Not the same object any more (it is combined with the lock's), but it follows it.
            const passed = supportLlmServiceMock.chatStream.mock.calls[0]?.at(-1) as AbortSignal
            expect(passed.aborted).toBe(false)
            controller.abort()
            expect(passed.aborted).toBe(true)
            expect(loggerMock.error).not.toHaveBeenCalled()
            const events = broadcastServiceMock.broadcastMessageToUserConnection.mock.calls.map(
                (call) => JSON.stringify(call),
            )
            // The partial token was streamed (so the spy sees this connection's events)…
            expect(events.some((event) => event.includes('support_chat_token'))).toBe(true)
            // …but the abort produced no error event.
            expect(events.some((event) => event.includes('support_chat_error'))).toBe(false)
            expect(supportRepositoryMock.addUserMessageOnce).toHaveBeenCalledTimes(1)
            expect(supportRepositoryMock.addChatMessage).not.toHaveBeenCalled()
        })

        it('openChat forwards the signal and stays quiet when aborted', async () => {
            supportRepositoryMock.hasChatHistory.mockResolvedValue(false)
            supportLlmServiceMock.openChatStream.mockImplementation(abortingStream)
            const controller = new AbortController()

            const { supportService } = await loadSupportService()
            await supportService.runOpenChat(admissionOf(), uid(7), 'conn-1', controller.signal)

            const passed = supportLlmServiceMock.openChatStream.mock.calls[0]?.at(-1) as AbortSignal
            expect(passed.aborted).toBe(false)
            controller.abort()
            expect(passed.aborted).toBe(true)
            expect(loggerMock.error).not.toHaveBeenCalled()
        })
    })

    // Review of #208: a resend after a lost answer must not duplicate the message, and the
    // events of an answer say which message they belong to.
    // ADR 0003: the run tells the budget which paid calls it really started and what the
    // provider reported; a call it never reached is refunded by the settlement.
    describe('the run and the daily budget (feat-063, D2)', () => {
        const happyPath = () => {
            supportRepositoryMock.findRecentForContext.mockResolvedValue([])
            supportQueryTranslationServiceMock.translateToEnglish.mockResolvedValue('hello')
            supportEmbeddingServiceMock.search.mockResolvedValue([])
            supportLlmServiceMock.chatStream.mockImplementation(async function* () {
                yield 'a'
            })
            supportRepositoryMock.addChatMessage.mockResolvedValue(undefined)
        }

        it('marks each paid call as started right before it is made, in order', async () => {
            const order: string[] = []
            happyPath()
            supportQueryTranslationServiceMock.translateToEnglish.mockImplementation(() => {
                order.push('call:translation')
                return Promise.resolve('hello')
            })
            supportEmbeddingServiceMock.search.mockImplementation(() => {
                order.push('call:embedding')
                return Promise.resolve([])
            })
            supportLlmServiceMock.chatStream.mockImplementation(async function* () {
                order.push('call:chat')
                yield 'a'
            })

            const { supportService } = await loadSupportService()
            await supportService.runChat(
                admissionOf(order, undefined, { trackBegin: true }),
                uid(7),
                'hello',
                'conn-1',
            )

            expect(order.filter((e) => e.includes(':'))).toEqual([
                'begin:translation',
                'call:translation',
                'begin:embedding',
                'call:embedding',
                'begin:chat',
                'call:chat',
            ])
        })

        // feat-160 (ADR 0003, point 5): a call that is never made is not charged. Without a
        // configured provider the translation and the search answer without a request, and the
        // reservation used to be settled as if both had run.
        it('does not mark the translation or the search as started when no provider will be called', async () => {
            const order: string[] = []
            happyPath()
            supportQueryTranslationServiceMock.isConfigured.mockReturnValue(false)
            supportEmbeddingServiceMock.isConfigured.mockReturnValue(false)

            const { supportService } = await loadSupportService()
            await supportService.runChat(
                admissionOf(order, undefined, { trackBegin: true }),
                uid(7),
                'hello',
                'conn-1',
            )

            expect(order.filter((e) => e.startsWith('begin:'))).toEqual(['begin:chat'])
        })

        // The message being answered is left out of the history by its id. Left out
        // by its text, every earlier message with the same words went with it.
        it('keeps an earlier message with the same text in the history the model is shown', async () => {
            happyPath()
            const row = (id: bigint, role: 'user' | 'assistant', content: string) => ({
                id,
                userId: uid(7),
                role,
                content,
            })
            supportRepositoryMock.findRecentForContext.mockResolvedValue([
                row(897n, 'assistant', 'Do you use the mobile app?'),
                row(898n, 'user', 'yes'),
                row(899n, 'assistant', 'Is the app up to date?'),
                row(900n, 'user', 'yes'),
            ])

            const { supportService } = await loadSupportService()
            await supportService.runChat(admissionOf(), uid(7), 'yes', 'conn-1')

            const history = supportLlmServiceMock.chatStream.mock.calls[0]?.[2] as { id: bigint }[]
            expect(history.map((message) => message.id)).toEqual([897n, 898n, 899n])
        })

        it('hands each call a way to report its usage to the budget', async () => {
            happyPath()
            const admission = admissionOf()

            const { supportService } = await loadSupportService()
            await supportService.runChat(admission, uid(7), 'hello', 'conn-1')

            const translation = supportQueryTranslationServiceMock.translateToEnglish.mock
                .calls[0]?.[1] as { onUsage: (u: unknown) => void }
            translation.onUsage({ promptTokens: 1, completionTokens: 2, totalTokens: 3 })
            const embedding = supportEmbeddingServiceMock.search.mock.calls[0]?.[2] as {
                onUsage: (u: unknown) => void
            }
            embedding.onUsage({ promptTokens: 5, completionTokens: null, totalTokens: 5 })
            const chatOnUsage = llmUsageServiceMock.textUsageRecorder.mock.calls.find(
                (call) => call[0] === 'SUPPORT_CHAT',
            )?.[3] as (u: unknown) => void
            // No total, but both parts: the sum is what was spent.
            chatOnUsage({ promptTokens: 10, completionTokens: 20, totalTokens: null })
            // Nothing reported (cut off): unknown, so the estimate stays charged.
            chatOnUsage({ promptTokens: null, completionTokens: null, totalTokens: null })

            expect(admission.budget.record.mock.calls).toEqual([
                ['translation', 3],
                ['embedding', 5],
                ['chat', 30],
                ['chat', null],
            ])
        })

        it('starts no call when the run stops first, so everything is refunded', async () => {
            const admission = admissionOf([], lostLease())

            const { supportService } = await loadSupportService()
            await supportService.runChat(admission, uid(7), 'hello', 'conn-1')

            expect(admission.budget.begin).not.toHaveBeenCalled()
        })

        it('starts no call for a message the server already had', async () => {
            supportRepositoryMock.addUserMessageOnce.mockResolvedValue({ stored: false })
            const admission = admissionOf()

            const { supportService } = await loadSupportService()
            await supportService.runChat(
                admission,
                uid(7),
                'hello',
                'conn-1',
                undefined,
                undefined,
                'msg-1',
            )

            expect(admission.budget.begin).not.toHaveBeenCalled()
        })

        it('does not mark the later calls when the earlier one was the last the run reached', async () => {
            happyPath()
            const lost = new AbortController()
            supportRepositoryMock.findRecentForContext.mockImplementation(() => {
                lost.abort(lostLease().signal.reason)
                return Promise.resolve([])
            })

            const { supportService } = await loadSupportService()
            const admission = admissionOf([], lost)
            await supportService.runChat(admission, uid(7), 'hello', 'conn-1')

            // The translation was already running next to the history read; nothing after it.
            expect(admission.budget.begin.mock.calls).toEqual([['translation']])
        })

        // Review 2026-11-12 (feat-185, V14.4): an adapter that is not configured fails before any
        // request, so the answer is not charged either; the reserve goes back at settlement.
        it('does not mark the answer as started when its provider is not configured', async () => {
            const order: string[] = []
            happyPath()
            supportLlmServiceMock.isConfigured.mockReturnValue(false)
            supportLlmServiceMock.chatStream.mockImplementation(
                // eslint-disable-next-line require-yield -- fails before the first token
                async function* () {
                    throw new Error('OpenAI is not configured')
                },
            )

            const { supportService } = await loadSupportService()
            await supportService.runChat(
                admissionOf(order, undefined, { trackBegin: true }),
                uid(7),
                'hello',
                'conn-1',
            )

            expect(supportLlmServiceMock.isConfigured).toHaveBeenCalledWith('SUPPORT_SYSTEM')
            expect(order).not.toContain('begin:chat')
        })

        it('does not mark the greeting as started when its provider is not configured', async () => {
            supportRepositoryMock.hasChatHistory.mockResolvedValue(false)
            supportLlmServiceMock.isConfigured.mockReturnValue(false)
            supportLlmServiceMock.openChatStream.mockImplementation(
                // eslint-disable-next-line require-yield -- fails before the first token
                async function* () {
                    throw new Error('OpenAI is not configured')
                },
            )
            const admission = admissionOf()

            const { supportService } = await loadSupportService()
            await supportService.runOpenChat(admission, uid(7), 'conn-1')

            expect(supportLlmServiceMock.isConfigured).toHaveBeenCalledWith('SUPPORT_FIRST_CHAT')
            expect(admission.budget.begin).not.toHaveBeenCalled()
        })

        it('marks the greeting as one started answer', async () => {
            supportRepositoryMock.hasChatHistory.mockResolvedValue(false)
            supportLlmServiceMock.openChatStream.mockImplementation(async function* () {
                yield 'hi'
            })
            supportRepositoryMock.addChatMessage.mockResolvedValue(undefined)
            const admission = admissionOf()

            const { supportService } = await loadSupportService()
            await supportService.runOpenChat(admission, uid(7), 'conn-1')

            expect(admission.budget.begin.mock.calls).toEqual([['chat']])
            const onUsage = llmUsageServiceMock.textUsageRecorder.mock.calls.find(
                (call) => call[0] === 'SUPPORT_CHAT',
            )?.[3]
            expect(onUsage).toEqual(expect.any(Function))
        })
    })

    describe('the client message id', () => {
        const tellOrder = () => {
            const events: { event: string; payload: unknown }[] = []
            broadcastServiceMock.broadcastMessageToUserConnection.mockImplementation(
                (_user: string, _uuid: string, event: string, payload: unknown) => {
                    events.push({ event, payload })
                    return 1
                },
            )
            return events
        }

        it('stores the message under its id and puts the id on every event of the answer', async () => {
            supportRepositoryMock.findRecentForContext.mockResolvedValue([])
            supportQueryTranslationServiceMock.translateToEnglish.mockResolvedValue('hello')
            supportEmbeddingServiceMock.search.mockResolvedValue([])
            supportLlmServiceMock.chatStream.mockImplementation(async function* () {
                yield 'a'
            })
            supportRepositoryMock.addChatMessage.mockResolvedValue(undefined)
            const events = tellOrder()

            const { supportService } = await loadSupportService()
            await supportService.runChat(
                admissionOf(),
                uid(7),
                'hello',
                'conn-1',
                undefined,
                undefined,
                'msg-1',
            )

            expect(supportRepositoryMock.addUserMessageOnce).toHaveBeenCalledWith(
                7n,
                'hello',
                'msg-1',
            )
            expect(events.map((e) => e.event)).toEqual([
                'support_chat_token',
                'support_chat_complete',
            ])
            for (const { payload } of events) {
                expect(payload).toMatchObject({ clientMessageId: 'msg-1' })
            }
        })

        it('does not answer a message it already has: tells the client, runs no provider call, releases the lock', async () => {
            supportRepositoryMock.addUserMessageOnce.mockResolvedValue({ stored: false })
            const events = tellOrder()
            const admission = admissionOf()

            const { supportService } = await loadSupportService()
            await supportService.runChat(
                admission,
                uid(7),
                'hello',
                'conn-1',
                undefined,
                undefined,
                'msg-1',
            )

            expect(supportQueryTranslationServiceMock.translateToEnglish).not.toHaveBeenCalled()
            expect(supportLlmServiceMock.chatStream).not.toHaveBeenCalled()
            expect(admission.release).toHaveBeenCalledTimes(1)
            expect(events).toEqual([
                {
                    event: 'support_chat_error',
                    payload: {
                        message: 'This message was already received.',
                        code: 'message_already_received',
                        clientMessageId: 'msg-1',
                    },
                },
            ])
        })

        it('puts the id on the error event of a failed answer as well', async () => {
            supportRepositoryMock.findRecentForContext.mockRejectedValue(new Error('db down'))
            supportQueryTranslationServiceMock.translateToEnglish.mockResolvedValue('x')
            const events = tellOrder()

            const { supportService } = await loadSupportService()
            await supportService.runChat(
                admissionOf(),
                uid(7),
                'hello',
                'conn-1',
                undefined,
                undefined,
                'msg-1',
            )

            expect(events[0]?.payload).toMatchObject({
                code: 'chat_failed',
                clientMessageId: 'msg-1',
            })
        })

        it('leaves the id off the events when the client sent none', async () => {
            supportRepositoryMock.findRecentForContext.mockResolvedValue([])
            supportQueryTranslationServiceMock.translateToEnglish.mockResolvedValue('hello')
            supportEmbeddingServiceMock.search.mockResolvedValue([])
            supportLlmServiceMock.chatStream.mockImplementation(async function* () {
                yield 'a'
            })
            supportRepositoryMock.addChatMessage.mockResolvedValue(undefined)
            const events = tellOrder()

            const { supportService } = await loadSupportService()
            await supportService.runChat(admissionOf(), uid(7), 'hello', 'conn-1')

            for (const { payload } of events) expect(payload).not.toHaveProperty('clientMessageId')
        })
    })

    describe('answer language (code-issues item 52)', () => {
        it.each([
            ['uk', 'uk'],
            ['pt-BR', 'pt'],
            ['  DE ', 'de'],
            ['klingon', 'en'],
            [undefined, 'en'],
        ])('resolves %j to %j', async (language, expected) => {
            const { resolveSupportLanguage } = await loadSupportService()
            expect(resolveSupportLanguage(language)).toBe(expected)
        })

        it('passes the resolved language to the LLM instead of a hard-coded one', async () => {
            supportRepositoryMock.hasChatHistory.mockResolvedValue(false)
            supportLlmServiceMock.openChatStream.mockImplementation(async function* () {
                yield 'hi'
            })

            const { supportService } = await loadSupportService()
            await supportService.runOpenChat(admissionOf(), uid(7), 'conn-1', undefined, 'uk')

            expect(supportLlmServiceMock.openChatStream.mock.calls[0]?.[0]).toBe('uk')
        })
    })
    describe('admission (feat-063)', () => {
        it('admits a message that is within the limit and gets the lock, with the chat policy', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            const release = vi.fn().mockResolvedValue(true)
            acquireSupportLockMock.mockResolvedValue({
                release,
                lost: new AbortController().signal,
            })

            const { supportService } = await loadSupportService()
            const result = await supportService.admitChat(uid(7), 'hello')

            expect(Result.isOk(result)).toBe(true)
            expect(consumeAuthThrottleMock).toHaveBeenCalledWith(
                throttlePolicies.supportChatUser,
                '7',
            )
            // A short lease the live answer keeps renewing, and a ceiling on the whole answer
            // (three provider calls and the database) after which the lease is abandoned.
            // Told lost the longest database write before the key can expire.
            const { DATABASE_WRITE_BOUND_MS } = await import('#vendor/utils/redis/redis-lease.js')
            const lease = acquireSupportLockMock.mock.calls[0]?.[1] as {
                ttlMs: number
                renewEveryMs: number
                maxLifetimeMs: number
                stopBeforeExpiryMs: number
            }
            expect(acquireSupportLockMock).toHaveBeenCalledWith(7n, expect.anything())
            expect(lease.renewEveryMs).toBe(5_000)
            expect(lease.maxLifetimeMs).toBe(aiConfig.requestTimeoutMs * 3 + 60_000)
            expect(lease.stopBeforeExpiryMs).toBeGreaterThan(DATABASE_WRITE_BOUND_MS)
            expect(lease.ttlMs - lease.stopBeforeExpiryMs).toBeGreaterThanOrEqual(10_000)
        })

        it('uses the opening policy for the greeting', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            acquireSupportLockMock.mockResolvedValue({
                release: vi.fn(),
                lost: new AbortController().signal,
            })

            const { supportService } = await loadSupportService()
            await supportService.admitOpenChat(uid(7))

            expect(consumeAuthThrottleMock).toHaveBeenCalledWith(
                throttlePolicies.supportOpenChatUser,
                '7',
            )
        })

        it('refuses a message over the per-user limit before touching the lock', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: false, count: 21 })

            const { supportService } = await loadSupportService()
            const result = await supportService.admitChat(uid(7), 'hello')

            expect(Result.isError(result)).toBe(true)
            if (Result.isError(result)) {
                expect(result.error).toMatchObject({
                    _tag: 'RateLimited',
                    reason: 'support_rate_limited',
                    retryAfterSeconds: 60,
                })
            }
            expect(acquireSupportLockMock).not.toHaveBeenCalled()
        })

        it('refuses a message while the previous answer holds the lock', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            acquireSupportLockMock.mockResolvedValue(null)

            const { supportService } = await loadSupportService()
            const result = await supportService.admitChat(uid(7), 'hello')

            expect(Result.isError(result)).toBe(true)
            if (Result.isError(result)) {
                expect(result.error).toMatchObject({
                    _tag: 'RateLimited',
                    reason: 'support_busy',
                })
            }
        })

        // ADR 0004: a failure to check the limit propagates without taking the lock.
        it('lets a failure to check the limit propagate, without taking the lock', async () => {
            const redisError = new Error('redis down')
            consumeAuthThrottleMock.mockRejectedValue(redisError)

            const { supportService } = await loadSupportService()

            await expect(supportService.admitChat(uid(7), 'hello')).rejects.toBe(redisError)
            expect(acquireSupportLockMock).not.toHaveBeenCalled()
        })

        // The throttle uses its own Redis connection and throws plain ioredis errors; the
        // transport still answers 503, not 500 (classifyError recognises them).
        it.each(['Command timed out', 'Connection is closed.'])(
            'a Redis outage while checking the limit ("%s") becomes a 503 at the transport',
            async (message) => {
                const redisError = new Error(message)
                consumeAuthThrottleMock.mockRejectedValue(redisError)

                const { supportService } = await loadSupportService()

                await expect(supportService.admitChat(uid(7), 'hello')).rejects.toBe(redisError)
                expect(classifyError(redisError).code).toBe('service_unavailable')
                expect(acquireSupportLockMock).not.toHaveBeenCalled()
            },
        )

        it('lets a failure to take the lock propagate', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            const redisError = new Error('Command timed out')
            acquireSupportLockMock.mockRejectedValue(redisError)

            const { supportService } = await loadSupportService()

            await expect(supportService.admitChat(uid(7), 'hello')).rejects.toBe(redisError)
        })

        describe('the daily token budget (feat-063, D2)', () => {
            const lockOk = (order: string[] = []) => {
                const release = vi.fn(() => {
                    order.push('unlock')
                    return Promise.resolve(true)
                })
                acquireSupportLockMock.mockImplementation(() => {
                    order.push('lock')
                    return Promise.resolve({ release, lost: new AbortController().signal })
                })
                return release
            }

            it('reserves the estimate of the whole answer after the limit and the lock', async () => {
                consumeAuthThrottleMock.mockImplementation(() => {
                    order.push('throttle')
                    return Promise.resolve({ allowed: true, count: 1 })
                })
                const order: string[] = []
                lockOk(order)
                reserveDailyTokensMock.mockImplementation(() => {
                    order.push('reserve')
                    return Promise.resolve({ allowed: true, reservation: reservationOf() })
                })

                const { supportService } = await loadSupportService()
                const result = await supportService.admitChat(uid(7), 'a'.repeat(1000))

                expect(Result.isOk(result)).toBe(true)
                expect(order).toEqual(['throttle', 'lock', 'reserve'])
                expect(reserveDailyTokensMock).toHaveBeenCalledWith(
                    7n,
                    // 500 tokens of message; defaults: translation 500, answer 2048, allowance 8000
                    { translation: 1_000, embedding: 500, chat: 10_548 },
                    { limit: aiConfig.supportDailyTokenBudget },
                )
            })

            // support-budget.ts is a pure helper: the service hands it the limits of the prompts.
            it('reserves with the output limits an admin set on the prompts', async () => {
                consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
                lockOk()
                promptServiceMock.getMaxTokens.mockImplementation((type) =>
                    type === 'SUPPORT_SYSTEM'
                        ? 4_096
                        : type === 'SUPPORT_QUERY_TRANSLATION'
                          ? 100
                          : null,
                )

                try {
                    const { supportService } = await loadSupportService()
                    await supportService.admitChat(uid(7), 'abcd')
                } finally {
                    promptServiceMock.getMaxTokens.mockImplementation(() => null)
                }

                expect(reserveDailyTokensMock).toHaveBeenCalledWith(
                    7n,
                    { translation: 2 + 100, embedding: 2, chat: 8_000 + 2 + 4_096 },
                    { limit: aiConfig.supportDailyTokenBudget },
                )
            })

            it('reserves only the greeting for opening the chat', async () => {
                consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
                lockOk()

                const { supportService } = await loadSupportService()
                await supportService.admitOpenChat(uid(7))

                expect(reserveDailyTokensMock).toHaveBeenCalledWith(
                    7n,
                    { chat: 8_000 + 512 },
                    { limit: aiConfig.supportDailyTokenBudget },
                )
            })

            // Admission rollback: the lock this very admission took must not outlive the refusal.
            it('refuses a message over the budget with a 429 and frees the lock it took', async () => {
                consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
                const unlock = lockOk()
                reserveDailyTokensMock.mockResolvedValue({
                    allowed: false,
                    retryAfterSeconds: 3_600,
                })

                const { supportService } = await loadSupportService()
                const result = await supportService.admitChat(uid(7), 'hello')

                expect(Result.isError(result) && result.error).toMatchObject({
                    _tag: 'RateLimited',
                    reason: 'support_budget_exceeded',
                    retryAfterSeconds: 3_600,
                })
                expect(unlock).toHaveBeenCalledTimes(1)
            })

            it('frees the lock when the budget cannot be checked, then propagates', async () => {
                consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
                const unlock = lockOk()
                const redisError = new Error('Command timed out')
                reserveDailyTokensMock.mockRejectedValue(redisError)

                const { supportService } = await loadSupportService()

                await expect(supportService.admitChat(uid(7), 'hello')).rejects.toBe(redisError)
                expect(unlock).toHaveBeenCalledTimes(1)
            })

            it('does not touch the budget when the limit or the lock already refused', async () => {
                consumeAuthThrottleMock.mockResolvedValue({ allowed: false, count: 21 })
                const { supportService } = await loadSupportService()
                await supportService.admitChat(uid(7), 'hello')

                consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
                acquireSupportLockMock.mockResolvedValue(null)
                await supportService.admitChat(uid(7), 'hello')

                expect(reserveDailyTokensMock).not.toHaveBeenCalled()
            })

            it('release settles the budget first and then frees the lock', async () => {
                consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
                const order: string[] = []
                lockOk(order)
                reserveDailyTokensMock.mockResolvedValue({
                    allowed: true,
                    reservation: reservationOf(order),
                })

                const { supportService } = await loadSupportService()
                const result = await supportService.admitChat(uid(7), 'hello')
                if (!Result.isOk(result)) throw new Error('not admitted')
                order.length = 0
                await result.value.release()

                expect(order).toEqual(['settle', 'unlock'])
            })

            it('frees the lock even when the settlement fails', async () => {
                consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
                const unlock = lockOk()
                reserveDailyTokensMock.mockResolvedValue({
                    allowed: true,
                    reservation: {
                        ...reservationOf(),
                        settle: vi.fn().mockRejectedValue(new Error('bug')),
                    },
                })

                const { supportService } = await loadSupportService()
                const result = await supportService.admitChat(uid(7), 'hello')
                if (!Result.isOk(result)) throw new Error('not admitted')

                await expect(result.value.release()).resolves.toBeUndefined()
                expect(unlock).toHaveBeenCalledTimes(1)
            })

            it('hands the run the reservation to mark calls and report usage on', async () => {
                consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
                lockOk()
                const reservation = reservationOf()
                reserveDailyTokensMock.mockResolvedValue({ allowed: true, reservation })

                const { supportService } = await loadSupportService()
                const result = await supportService.admitChat(uid(7), 'hello')
                if (!Result.isOk(result)) throw new Error('not admitted')

                result.value.budget.begin('chat')
                result.value.budget.record('chat', 321)

                expect(reservation.begin).toHaveBeenCalledWith('chat')
                expect(reservation.record).toHaveBeenCalledWith('chat', 321)
            })
        })

        it('release frees the lock, and a failing release is logged, not raised', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            const release = vi.fn().mockRejectedValue(new Error('redis down'))
            acquireSupportLockMock.mockResolvedValue({
                release,
                lost: new AbortController().signal,
            })

            const { supportService } = await loadSupportService()
            const result = await supportService.admitChat(uid(7), 'hello')
            if (!Result.isOk(result)) throw new Error('not admitted')

            await expect(result.value.release()).resolves.toBeUndefined()

            expect(release).toHaveBeenCalledTimes(1)
            expect(loggerMock.warn).toHaveBeenCalled()
        })
    })

    describe('a run releases the lock before it tells the client (feat-063)', () => {
        const tellOrder = (order: string[]) => {
            broadcastServiceMock.broadcastMessageToUserConnection.mockImplementation(
                (_user: string, _uuid: string, event: string) => {
                    order.push(event)
                    return 1
                },
            )
        }

        it('chat: tokens, then the release, then the complete event', async () => {
            const order: string[] = []
            tellOrder(order)
            supportRepositoryMock.addChatMessage.mockResolvedValue(undefined)
            supportRepositoryMock.findRecentForContext.mockResolvedValue([])
            supportQueryTranslationServiceMock.translateToEnglish.mockResolvedValue('hello')
            supportEmbeddingServiceMock.search.mockResolvedValue([])
            supportLlmServiceMock.chatStream.mockImplementation(async function* () {
                yield 'a'
                yield 'b'
            })
            const admission = admissionOf(order)

            const { supportService } = await loadSupportService()
            await supportService.runChat(admission, uid(7), 'hello', 'conn-1')

            expect(order).toEqual([
                'support_chat_token',
                'support_chat_token',
                'release',
                'support_chat_complete',
            ])
            expect(admission.release).toHaveBeenCalledTimes(1)
        })

        // feat-124 (L9): a slow tab keeps its stream; only a gone one hands it to every tab.
        it.each([
            ['still registered (a buffered send included)', 'connection', {}],
            ['gone (closed or reconnected)', 'every tab', undefined],
        ])('the asking connection %s: tokens go to %s', async (_label, target, registered) => {
            registryMock.getConnection.mockReturnValue(registered)
            supportRepositoryMock.addChatMessage.mockResolvedValue(undefined)
            supportRepositoryMock.findRecentForContext.mockResolvedValue([])
            supportQueryTranslationServiceMock.translateToEnglish.mockResolvedValue('hello')
            supportEmbeddingServiceMock.search.mockResolvedValue([])
            supportLlmServiceMock.chatStream.mockImplementation(async function* () {
                yield 'a'
            })

            const { supportService } = await loadSupportService()
            await supportService.runChat(admissionOf([]), uid(7), 'hello', 'conn-1')

            const toConnection = broadcastServiceMock.broadcastMessageToUserConnection.mock.calls
            const toAll = broadcastServiceMock.broadcastMessageToUser.mock.calls
            const tokens = (calls: unknown[][]) =>
                calls.filter((call) => call.includes('support_chat_token')).length
            if (target === 'connection') {
                expect(tokens(toConnection)).toBe(1)
                expect(tokens(toAll)).toBe(0)
            } else {
                expect(tokens(toConnection)).toBe(0)
                expect(tokens(toAll)).toBe(1)
            }
            registryMock.getConnection.mockReturnValue({})
        })

        it('chat failure: the release, then support_chat_error with a code', async () => {
            const order: string[] = []
            tellOrder(order)
            supportRepositoryMock.addChatMessage.mockResolvedValue(undefined)
            supportRepositoryMock.findRecentForContext.mockResolvedValue([])
            supportQueryTranslationServiceMock.translateToEnglish.mockRejectedValue(
                new Error('provider down'),
            )
            const admission = admissionOf(order)

            const { supportService } = await loadSupportService()
            await supportService.runChat(admission, uid(7), 'hello', 'conn-1')

            expect(order).toEqual(['release', 'support_chat_error'])
            expect(broadcastServiceMock.broadcastMessageToUserConnection).toHaveBeenCalledWith(
                '7',
                'conn-1',
                'support_chat_error',
                { message: 'Chat failed', code: 'chat_failed' },
            )
        })

        it('openChat failure: the release, then support_chat_error with its own code', async () => {
            const order: string[] = []
            tellOrder(order)
            supportRepositoryMock.hasChatHistory.mockRejectedValue(new Error('db down'))
            const admission = admissionOf(order)

            const { supportService } = await loadSupportService()
            await supportService.runOpenChat(admission, uid(7), 'conn-1')

            expect(order).toEqual(['release', 'support_chat_error'])
            expect(broadcastServiceMock.broadcastMessageToUserConnection).toHaveBeenCalledWith(
                '7',
                'conn-1',
                'support_chat_error',
                { message: 'Failed to open support chat', code: 'open_chat_failed' },
            )
        })

        it('releases once and says nothing when the connection closed (abort)', async () => {
            const order: string[] = []
            tellOrder(order)
            supportRepositoryMock.addChatMessage.mockResolvedValue(undefined)
            supportRepositoryMock.findRecentForContext.mockResolvedValue([])
            supportQueryTranslationServiceMock.translateToEnglish.mockRejectedValue(
                new DOMException('closed', 'AbortError'),
            )
            const admission = admissionOf(order)

            const { supportService } = await loadSupportService()
            await supportService.runChat(admission, uid(7), 'hello', 'conn-1')

            expect(order).toEqual(['release'])
            expect(admission.release).toHaveBeenCalledTimes(1)
        })

        // The review of feat-063: the database waits of a run are not bounded by the provider
        // timeout, so a run can resume after its lock was lost. It must not start the next
        // paid step then, or two answers stream at once.
        describe('a run whose lock was lost', () => {
            it('chat: stops before any paid call, saves no answer, tells the client', async () => {
                const order: string[] = []
                tellOrder(order)
                const lost = new AbortController()
                supportRepositoryMock.addChatMessage.mockResolvedValue(undefined)
                // The lock is lost while the history is still being read.
                supportRepositoryMock.findRecentForContext.mockImplementation(() => {
                    lost.abort(lostLease().signal.reason)
                    return Promise.resolve([])
                })
                supportQueryTranslationServiceMock.translateToEnglish.mockResolvedValue('hello')
                const admission = admissionOf(order, lost)

                const { supportService } = await loadSupportService()
                await supportService.runChat(admission, uid(7), 'hello', 'conn-1')

                expect(supportEmbeddingServiceMock.search).not.toHaveBeenCalled()
                expect(supportLlmServiceMock.chatStream).not.toHaveBeenCalled()
                expect(supportRepositoryMock.addUserMessageOnce).toHaveBeenCalledTimes(1)
                expect(supportRepositoryMock.addChatMessage).not.toHaveBeenCalled()
                expect(order).toEqual(['release', 'support_chat_error'])
                expect(broadcastServiceMock.broadcastMessageToUserConnection).toHaveBeenCalledWith(
                    '7',
                    'conn-1',
                    'support_chat_error',
                    {
                        message: 'The answer was interrupted. Please try again.',
                        code: 'chat_interrupted',
                    },
                )
            })

            it('chat: does not even start when the lock was lost on admission', async () => {
                const admission = admissionOf([], lostLease())

                const { supportService } = await loadSupportService()
                await supportService.runChat(admission, uid(7), 'hello', 'conn-1')

                expect(supportRepositoryMock.addUserMessageOnce).not.toHaveBeenCalled()
                expect(supportQueryTranslationServiceMock.translateToEnglish).not.toHaveBeenCalled()
            })

            it('chat: the lost lock reaches the provider calls as their abort signal', async () => {
                const lost = new AbortController()
                supportRepositoryMock.addChatMessage.mockResolvedValue(undefined)
                supportRepositoryMock.findRecentForContext.mockResolvedValue([])
                supportQueryTranslationServiceMock.translateToEnglish.mockResolvedValue('hello')
                supportEmbeddingServiceMock.search.mockResolvedValue([])
                let streamSignal: AbortSignal | undefined
                supportLlmServiceMock.chatStream.mockImplementation(async function* (
                    ...args: unknown[]
                ) {
                    streamSignal = args[5] as AbortSignal
                    yield 'a'
                    lost.abort(lostLease().signal.reason)
                    yield 'b'
                })
                const admission = admissionOf([], lost)

                const { supportService } = await loadSupportService()
                await supportService.runChat(admission, uid(7), 'hello', 'conn-1')

                expect(streamSignal?.aborted).toBe(true)
                // Not saved: the answer was cut off by the lock, not completed.
                expect(supportRepositoryMock.addChatMessage).not.toHaveBeenCalled()
            })

            it('chat: a closed connection still goes quiet when the lock is fine', async () => {
                // The existing behaviour: abort of the connection is not a failure.
                const controller = new AbortController()
                supportRepositoryMock.addChatMessage.mockResolvedValue(undefined)
                supportRepositoryMock.findRecentForContext.mockResolvedValue([])
                supportQueryTranslationServiceMock.translateToEnglish.mockImplementation(() => {
                    controller.abort()
                    return Promise.reject(new DOMException('aborted', 'AbortError'))
                })

                const { supportService } = await loadSupportService()
                await supportService.runChat(
                    admissionOf(),
                    uid(7),
                    'hello',
                    'conn-1',
                    controller.signal,
                )

                expect(broadcastServiceMock.broadcastMessageToUserConnection).not.toHaveBeenCalled()
            })

            // Review of #208: after the lock is lost nothing of this run may reach the client or
            // the user: a late event could end the answer of the request that took the lock over.
            it('chat: sends no token after the lock was lost', async () => {
                const lost = new AbortController()
                supportRepositoryMock.findRecentForContext.mockResolvedValue([])
                supportQueryTranslationServiceMock.translateToEnglish.mockResolvedValue('hello')
                supportEmbeddingServiceMock.search.mockResolvedValue([])
                // A provider that does not look at the signal keeps producing tokens.
                supportLlmServiceMock.chatStream.mockImplementation(async function* () {
                    yield 'a'
                    lost.abort(lostLease().signal.reason)
                    yield 'b'
                    yield 'c'
                })
                const order: string[] = []
                tellOrder(order)

                const { supportService } = await loadSupportService()
                await supportService.runChat(admissionOf(order, lost), uid(7), 'hello', 'conn-1')

                expect(order).toEqual(['support_chat_token', 'release', 'support_chat_error'])
            })

            it('chat: tells nobody "complete" and notifies nobody when the lock was lost while the answer was being saved', async () => {
                const lost = new AbortController()
                supportRepositoryMock.findRecentForContext.mockResolvedValue([])
                supportQueryTranslationServiceMock.translateToEnglish.mockResolvedValue('hello')
                supportEmbeddingServiceMock.search.mockResolvedValue([])
                supportLlmServiceMock.chatStream.mockImplementation(async function* () {
                    yield 'answer'
                })
                // The INSERT of the answer is still running when the lock is lost.
                supportRepositoryMock.addChatMessage.mockImplementation(() => {
                    lost.abort(lostLease().signal.reason)
                    return Promise.resolve(undefined)
                })
                const order: string[] = []
                tellOrder(order)

                const { supportService } = await loadSupportService()
                await supportService.runChat(admissionOf(order, lost), uid(7), 'hello', 'conn-1')

                expect(userNotificationServiceMock.supportReply).not.toHaveBeenCalled()
                expect(order).not.toContain('support_chat_complete')
                expect(order).toEqual(['support_chat_token', 'release', 'support_chat_error'])
            })

            it('openChat: sends no token after the lock was lost', async () => {
                const lost = new AbortController()
                supportRepositoryMock.hasChatHistory.mockResolvedValue(false)
                supportLlmServiceMock.openChatStream.mockImplementation(async function* () {
                    yield 'a'
                    lost.abort(lostLease().signal.reason)
                    yield 'b'
                })
                const order: string[] = []
                tellOrder(order)

                const { supportService } = await loadSupportService()
                await supportService.runOpenChat(admissionOf(order, lost), uid(7), 'conn-1')

                expect(order).toEqual(['support_chat_token', 'release', 'support_chat_error'])
                expect(supportRepositoryMock.addChatMessage).not.toHaveBeenCalled()
            })

            it('openChat: stops before the model call and tells the client', async () => {
                const order: string[] = []
                tellOrder(order)
                const lost = new AbortController()
                supportRepositoryMock.hasChatHistory.mockImplementation(() => {
                    lost.abort(lostLease().signal.reason)
                    return Promise.resolve(false)
                })
                const admission = admissionOf(order, lost)

                const { supportService } = await loadSupportService()
                await supportService.runOpenChat(admission, uid(7), 'conn-1')

                expect(supportLlmServiceMock.openChatStream).not.toHaveBeenCalled()
                expect(order).toEqual(['release', 'support_chat_error'])
            })
        })

        it('openChat with an existing history writes nothing and still releases', async () => {
            const order: string[] = []
            tellOrder(order)
            supportRepositoryMock.hasChatHistory.mockResolvedValue(true)
            const admission = admissionOf(order)

            const { supportService } = await loadSupportService()
            await supportService.runOpenChat(admission, uid(7), 'conn-1')

            expect(order).toEqual(['release'])
            expect(supportLlmServiceMock.openChatStream).not.toHaveBeenCalled()
        })

        it('never rejects, even when telling the client fails', async () => {
            broadcastServiceMock.broadcastMessageToUserConnection.mockImplementation(() => {
                throw new Error('socket gone')
            })
            broadcastServiceMock.broadcastMessageToUser.mockImplementation(() => {
                throw new Error('socket gone')
            })
            supportRepositoryMock.hasChatHistory.mockRejectedValue(new Error('db down'))
            const admission = admissionOf()

            const { supportService } = await loadSupportService()

            await expect(
                supportService.runOpenChat(admission, uid(7), 'conn-1'),
            ).resolves.toBeUndefined()
            expect(admission.release).toHaveBeenCalledTimes(1)
        })
    })
})

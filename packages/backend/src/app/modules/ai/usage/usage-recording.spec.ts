import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LlmSystemPromptId } from '#app/shared/domain/ids.js'
import { uid } from '../../../../test-support/ids.js'

// feat-028 (code-issues item 53): every AI call produces a usage row; unknown
// counts are NULL, not 0.

const usageConfig = vi.hoisted(() => ({ storePrompts: true, promptRetentionDays: 30 }))
vi.mock('#config/ai.js', () => ({
    default: {
        usage: usageConfig,
        drivers: { text: 'openai' },
        requestTimeoutMs: 1000,
        providers: {
            openai: { apiKey: 'k', chatModel: 'gpt-test', chatApiUrl: 'https://llm.test/chat' },
            xai: { apiKey: 'k', chatModel: 'grok-test' },
            mistralai: { apiKey: 'k', textModel: 'mistral-test' },
        },
        openaiEmbedding: { apiKey: 'k', model: 'emb-test', dimensions: 3 },
        configError: null,
    },
}))
const logger = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }))
vi.mock('#logger', () => ({ default: logger }))

const insertText = vi.fn((_row: unknown) => Promise.resolve())
vi.mock('#app/modules/ai/usage/llm-usage-repository.js', () => ({
    llmUsageRepository: { insertText },
}))

const mistralStream = vi.fn()
vi.mock('@mistralai/mistralai', () => ({
    Mistral: class {
        chat = { stream: mistralStream }
    },
}))
const embeddingsCreate = vi.fn()
vi.mock('openai', () => ({
    default: class {
        embeddings = { create: embeddingsCreate }
    },
}))

const { llmUsageService } = await import('./llm-usage-service.js')

afterEach(() => {
    vi.clearAllMocks()
    usageConfig.storePrompts = true
})

// The usage log is an audit of tokens and cost. A prompt holds what the user wrote
// (and, for the support chat, their chat history), kept for ever and shown to every admin:
// by default only a hash and a length are kept.
describe('llmUsageService.recordText: what is kept of the prompt', () => {
    const PROMPT = '[system]\nBe kind.\n\n[user]\nMy email is jane@example.com'
    const usage = { promptTokens: 3, completionTokens: 4, totalTokens: 7 }
    const record = (): void => {
        llmUsageService.textUsageRecorder('SUPPORT_CHAT', uid(5))(usage, 'gpt-test', PROMPT)
    }
    const sha256 = async (text: string): Promise<string> =>
        (await import('node:crypto')).createHash('sha256').update(text, 'utf8').digest('hex')

    it('keeps no text by default, only the hash and the length', async () => {
        usageConfig.storePrompts = false

        record()

        const row = insertText.mock.calls[0]?.[0] as Record<string, unknown>
        expect(row['finalPrompt']).toBe('')
        expect(row['promptSha256']).toBe(await sha256(PROMPT))
        expect(row['promptChars']).toBe(PROMPT.length)
        expect(
            JSON.stringify(row, (_key, item: unknown) =>
                typeof item === 'bigint' ? String(item) : item,
            ),
        ).not.toContain('jane@example.com')
        // The audit itself is intact.
        expect(row).toMatchObject({ feature: 'SUPPORT_CHAT', totalTokens: 7, model: 'gpt-test' })
    })

    it('keeps the text as well, when asked to', async () => {
        usageConfig.storePrompts = true

        record()

        const row = insertText.mock.calls[0]?.[0] as Record<string, unknown>
        expect(row['finalPrompt']).toBe(PROMPT)
        expect(row['promptSha256']).toBe(await sha256(PROMPT))
        expect(row['promptChars']).toBe(PROMPT.length)
    })

    it('counts characters, not UTF-16 units, so it agrees with the database', () => {
        usageConfig.storePrompts = false

        llmUsageService.textUsageRecorder('PROMPT_TEST', null)(usage, 'm', 'a😀b')

        expect((insertText.mock.calls[0]?.[0] as Record<string, unknown>)['promptChars']).toBe(3)
    })

    it('gives the same hash to the same prompt, and another to another', () => {
        usageConfig.storePrompts = false
        // One recorder per call (feat-118: a recorder writes one row).
        const record = (prompt: string): void => {
            llmUsageService.textUsageRecorder('PROMPT_TEST', null)(usage, 'm', prompt)
        }

        record('one')
        record('one')
        record('two')

        const hashes = insertText.mock.calls.map(
            (call) => (call[0] as Record<string, unknown>)['promptSha256'],
        )
        expect(hashes[0]).toBe(hashes[1])
        expect(hashes[0]).not.toBe(hashes[2])
    })
})

describe('llmUsageService.textUsageRecorder: the budget hook (feat-063, D2)', () => {
    it('hands the reported usage to onUsage as well as writing the row', () => {
        const onUsage = vi.fn()
        const record = llmUsageService.textUsageRecorder('SUPPORT_CHAT', uid(5), null, onUsage)
        const usage = { promptTokens: 3, completionTokens: 4, totalTokens: 7 }

        record(usage, 'gpt-test', 'final')

        expect(onUsage).toHaveBeenCalledWith(usage)
        expect(insertText).toHaveBeenCalledTimes(1)
    })

    it('still writes the row when onUsage throws', () => {
        const record = llmUsageService.textUsageRecorder('SUPPORT_CHAT', uid(5), null, () => {
            throw new Error('budget bookkeeping failed')
        })

        expect(() => {
            record({ promptTokens: null, completionTokens: null, totalTokens: null }, 'm', 'p')
        }).not.toThrow()
        expect(insertText).toHaveBeenCalledTimes(1)
    })
})

describe('llmUsageService.textUsageRecorder', () => {
    it('writes one row with the feature, user, prompt and the reported counts', () => {
        const record = llmUsageService.textUsageRecorder(
            'PROMPT_TEST',
            uid(5),
            9n as LlmSystemPromptId,
        )
        record({ promptTokens: 3, completionTokens: 4, totalTokens: 7 }, 'gpt-test', 'final')
        expect(insertText).toHaveBeenCalledWith(
            expect.objectContaining({
                userId: uid(5),
                llmSystemPromptId: 9n,
                feature: 'PROMPT_TEST',
                model: 'gpt-test',
                finalPrompt: 'final',
                promptTokens: 3,
                completionTokens: 4,
                totalTokens: 7,
            }),
        )
    })

    it('keeps unknown counts and a missing user as NULL', () => {
        llmUsageService.textUsageRecorder('SUPPORT_EMBEDDING', null)(
            { promptTokens: null, completionTokens: null, totalTokens: null },
            'emb-test',
            'text',
        )
        expect(insertText).toHaveBeenCalledWith(
            expect.objectContaining({ userId: null, promptTokens: null, totalTokens: null }),
        )
    })
})

describe('adapters report usage, known or not', () => {
    it('mistral without usage still calls onComplete with NULL counts and warns', async () => {
        mistralStream.mockResolvedValue(
            (async function* () {
                yield { data: { choices: [{ delta: { content: 'hi' } }] } }
            })(),
        )
        const onComplete = vi.fn()
        const { mistralaiTextAdapter } = await import('../adapters/mistralai-text-adapter.js')
        const chunks: string[] = []
        for await (const chunk of mistralaiTextAdapter.streamText(
            { systemPrompt: 's', userPrompt: 'u' },
            onComplete,
        ))
            chunks.push(chunk)

        expect(onComplete).toHaveBeenCalledWith(
            { promptTokens: null, completionTokens: null, totalTokens: null },
            'mistral-test',
            expect.any(String),
        )
        expect(logger.warn).toHaveBeenCalledWith(
            { model: 'mistral-test' },
            'Mistral adapter: provider reported no usage',
        )
    })

    it('embeddings report prompt/total tokens and NULL completion tokens', async () => {
        embeddingsCreate.mockResolvedValue({
            data: [{ index: 0, embedding: [1, 2, 3] }],
            usage: { prompt_tokens: 6, total_tokens: 6 },
        })
        const onComplete = vi.fn()
        const { openaiEmbeddingAdapter } = await import('../adapters/openai-embedding-adapter.js')
        await openaiEmbeddingAdapter.embed('question', { onComplete })

        expect(onComplete).toHaveBeenCalledWith(
            { promptTokens: 6, completionTokens: null, totalTokens: 6 },
            'emb-test',
            'question',
            { status: 'completed', tokensEstimated: false },
        )
    })

    // Without reported usage the row gets an estimate of every text, marked as such.
    it('embeddings without usage report an estimate, marked as estimated', async () => {
        embeddingsCreate.mockResolvedValue({
            data: [
                { index: 0, embedding: [1] },
                { index: 1, embedding: [2] },
            ],
        })
        const onComplete = vi.fn()
        const { openaiEmbeddingAdapter } = await import('../adapters/openai-embedding-adapter.js')
        await openaiEmbeddingAdapter.embedBatch(['abc', 'de'], { onComplete })

        expect(onComplete).toHaveBeenCalledTimes(1)
        expect(onComplete.mock.calls[0]?.[0]).toEqual({
            promptTokens: 3,
            completionTokens: null,
            totalTokens: 3,
        })
        expect(onComplete.mock.calls[0]?.[3]).toEqual({
            status: 'completed',
            tokensEstimated: true,
        })
    })

    it('a failed embedding request is reported once as failed, with an estimate', async () => {
        embeddingsCreate.mockRejectedValue(new Error('provider down'))
        const onComplete = vi.fn()
        const { openaiEmbeddingAdapter } = await import('../adapters/openai-embedding-adapter.js')

        await expect(openaiEmbeddingAdapter.embed('question', { onComplete })).rejects.toThrow(
            'provider down',
        )

        expect(onComplete).toHaveBeenCalledTimes(1)
        expect(onComplete.mock.calls[0]?.[3]).toEqual({ status: 'failed', tokensEstimated: true })
        expect(onComplete.mock.calls[0]?.[0]).toMatchObject({ promptTokens: 4, totalTokens: 4 })
    })

    // The audited adapter writes one row however the call ends.
    it('mistral cut off on its last chunk is one aborted row with the reported tokens', async () => {
        mistralStream.mockResolvedValue(
            (async function* () {
                yield { data: { choices: [{ delta: { content: 'he' } }] } }
                yield {
                    data: {
                        choices: [{ delta: { content: 'llo' } }],
                        usage: { promptTokens: 5, completionTokens: 2, totalTokens: 7 },
                    },
                }
            })(),
        )
        const { mistralaiTextAdapter } = await import('../adapters/mistralai-text-adapter.js')
        const { withUsageAudit } = await import('./usage-audit.js')
        const audited = withUsageAudit(mistralaiTextAdapter)

        for await (const chunk of audited.streamText(
            { systemPrompt: 's', userPrompt: 'u' },
            llmUsageService.textUsageRecorder('SUPPORT_CHAT', uid(5)),
        )) {
            if (chunk === 'llo') break
        }

        expect(insertText).toHaveBeenCalledTimes(1)
        expect(insertText.mock.calls[0]?.[0]).toMatchObject({
            status: 'aborted',
            tokensEstimated: false,
            totalTokens: 7,
            model: 'mistral-test',
        })
    })

    it('a mistral request that fails is one failed row with an estimate', async () => {
        mistralStream.mockRejectedValue(new Error('provider down'))
        const { mistralaiTextAdapter } = await import('../adapters/mistralai-text-adapter.js')
        const { withUsageAudit } = await import('./usage-audit.js')

        const consume = async (): Promise<void> => {
            for await (const chunk of withUsageAudit(mistralaiTextAdapter).streamText(
                { systemPrompt: 's', userPrompt: 'u' },
                llmUsageService.textUsageRecorder('SUPPORT_CHAT', uid(5)),
            ))
                expect(chunk).toBeDefined()
        }
        await expect(consume()).rejects.toThrow('provider down')

        expect(insertText).toHaveBeenCalledTimes(1)
        expect(insertText.mock.calls[0]?.[0]).toMatchObject({
            status: 'failed',
            tokensEstimated: true,
            completionTokens: 0,
        })
    })

    // feat-119 (F4): reading the vectors is part of the audited call.
    it.each([
        ['an empty response to embed', () => openaiEmbed('question'), []],
        ['fewer vectors than texts', () => openaiBatch(['a', 'b']), [{ index: 0, embedding: [1] }]],
    ])('%s is one failed row with the reported usage', async (_label, call, data) => {
        embeddingsCreate.mockResolvedValue({ data, usage: { prompt_tokens: 6, total_tokens: 6 } })
        const onComplete = vi.fn()
        onCompleteHolder.current = onComplete

        await expect(call()).rejects.toThrow('OpenAI Embedding')

        expect(onComplete).toHaveBeenCalledTimes(1)
        expect(onComplete.mock.calls[0]?.[0]).toEqual({
            promptTokens: 6,
            completionTokens: null,
            totalTokens: 6,
        })
        expect(onComplete.mock.calls[0]?.[3]).toEqual({ status: 'failed', tokensEstimated: false })
    })
})

const onCompleteHolder: { current: ((...args: never[]) => void) | undefined } = {
    current: undefined,
}
const openaiEmbed = async (text: string): Promise<unknown> => {
    const { openaiEmbeddingAdapter } = await import('../adapters/openai-embedding-adapter.js')
    return openaiEmbeddingAdapter.embed(text, { onComplete: onCompleteHolder.current as never })
}
const openaiBatch = async (texts: string[]): Promise<unknown> => {
    const { openaiEmbeddingAdapter } = await import('../adapters/openai-embedding-adapter.js')
    return openaiEmbeddingAdapter.embedBatch(texts, {
        onComplete: onCompleteHolder.current as never,
    })
}

// feat-121 (M2): an embedding cancelled by its caller with a custom reason is aborted.
describe('embedding cancelled by the caller', () => {
    it('is aborted whatever the reason is called', async () => {
        const controller = new AbortController()
        const reason = Object.assign(new Error('lock lost'), {
            name: 'KnowledgeBaseInitLockLostError',
        })
        embeddingsCreate.mockImplementation(() => {
            controller.abort(reason)
            return Promise.reject(reason)
        })
        const onComplete = vi.fn()
        const { openaiEmbeddingAdapter } = await import('../adapters/openai-embedding-adapter.js')

        await expect(
            openaiEmbeddingAdapter.embed('q', { onComplete, signal: controller.signal }),
        ).rejects.toThrow('lock lost')

        expect(onComplete.mock.calls[0]?.[3]).toEqual({ status: 'aborted', tokensEstimated: true })
    })

    it('a timeout, with the caller still waiting, stays failed', async () => {
        const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' })
        embeddingsCreate.mockRejectedValue(timeout)
        const onComplete = vi.fn()
        const { openaiEmbeddingAdapter } = await import('../adapters/openai-embedding-adapter.js')

        await expect(
            openaiEmbeddingAdapter.embed('q', { onComplete, signal: new AbortController().signal }),
        ).rejects.toThrow('timed out')

        expect(onComplete.mock.calls[0]?.[3]).toEqual({ status: 'failed', tokensEstimated: true })
    })
})

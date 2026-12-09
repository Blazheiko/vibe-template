import { Result } from 'better-result'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
    call,
    firstArg,
    notFoundResult,
    REFUSED_IDS,
    USER_7,
} from '../../../test-support/controller-inputs.js'

// feat-262 (contract table), the rows of the `support` module: every controller input that carries
// a row id refuses '0', '007', 2^63 and ' 1' before the service, and passes a canonical id as a
// bigint. The base rows: app/routes/entity-id-inputs.spec.ts.

const mocks = vi.hoisted(() => ({
    kbGetById: vi.fn(),
    getScreenshotUrl: vi.fn(),
    getChatHistory: vi.fn(),
}))

vi.mock('#app/features/support/knowledge-base-service.js', () => ({
    knowledgeBaseService: { getById: mocks.kbGetById, getScreenshotUrl: mocks.getScreenshotUrl },
}))
vi.mock('#app/features/support/knowledge-base-init-service.js', () => ({
    knowledgeBaseInitService: {},
}))
vi.mock('#app/features/support/support-service.js', () => ({
    supportService: { getChatHistory: mocks.getChatHistory },
}))

const { default: AdminKnowledgeBaseController } =
    await import('#app/features/support/admin-knowledge-base-controller.js')
const { default: SupportController } = await import('#app/features/support/support-controller.js')

afterEach(() => {
    vi.clearAllMocks()
})

function arrangeServices() {
    mocks.kbGetById.mockResolvedValue(notFoundResult())
    mocks.getScreenshotUrl.mockResolvedValue(notFoundResult())
    mocks.getChatHistory.mockResolvedValue(Result.ok({ data: [], hasMore: false }))
}

describe('feat-262 contract table: support controller inputs', () => {
    describe.each([
        {
            name: 'knowledge base :id',
            status: 400,
            run: (raw: string) =>
                call((c) => AdminKnowledgeBaseController.getById(c, USER_7), {
                    params: { id: raw },
                }),
            got: () => firstArg(mocks.kbGetById, (a) => a[0]),
        },
        {
            name: 'support :articleId',
            status: 400,
            run: (raw: string) =>
                call((c) => SupportController.getScreenshot(c, USER_7), {
                    params: { articleId: raw },
                }),
            got: () => firstArg(mocks.getScreenshotUrl, (a) => a[0]),
        },
        {
            // Read by its brand in the controller, not by a throwing cast in the service.
            name: 'support ?before',
            status: 400,
            run: (raw: string) =>
                call((c) => SupportController.getChatHistory(c, USER_7), {
                    query: { before: raw, limit: 20 },
                }),
            got: () => firstArg(mocks.getChatHistory, (a) => (a[1] as { before?: unknown }).before),
        },
    ])('$name: id constructor', ({ status, run, got }) => {
        it.each(REFUSED_IDS)('answers %j with %s before the service', async (raw) => {
            arrangeServices()
            expect(await run(raw)).toBe(status)
            expect(got()).toBeUndefined()
        })

        it('passes a canonical id to the service as a bigint', async () => {
            arrangeServices()
            await run('42')
            expect(got()).toBe(42n)
        })
    })
})

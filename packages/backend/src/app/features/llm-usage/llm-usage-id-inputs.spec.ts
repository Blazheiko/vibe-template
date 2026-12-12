import { afterEach, describe, expect, it, vi } from 'vitest'

import type { UserId } from '#app/shared/domain/ids.js'
import { call, firstArg, TOO_BIG, USER_7 } from '../../../test-support/controller-inputs.js'

// feat-262 (contract table), the row of the `ai` module: the LLM usage ?userId filter. The base
// rows: app/routes/entity-id-inputs.spec.ts.

const mocks = vi.hoisted(() => ({ getTextUsage: vi.fn() }))

vi.mock('#app/features/llm-usage/llm-usage-query-service.js', () => ({
    llmUsageQueryService: { getTextUsage: mocks.getTextUsage, getStats: vi.fn() },
}))

const { default: LlmUsageController } =
    await import('#app/features/llm-usage/llm-usage-controller.js')

afterEach(() => {
    vi.clearAllMocks()
})

const arrangeServices = () => mocks.getTextUsage.mockResolvedValue({ rows: [], total: 0 })

describe('feat-262 contract table: llm usage ?userId', () => {
    it.each(['abc', '0x10', '-5', ' 1', '  ', '0', '007', TOO_BIG])(
        'llm usage ?userId=%j is 400 instead of a dropped filter',
        async (raw) => {
            arrangeServices()
            const status = await call((c) => LlmUsageController.getTextUsage(c, USER_7), {
                query: { page: 1, limit: 10, userId: raw },
            })
            expect(status).toBe(400)
            expect(mocks.getTextUsage).not.toHaveBeenCalled()
        },
    )

    it.each([
        ['absent', undefined],
        ['empty', ''],
    ])('llm usage with %s userId answers 200 without a user filter', async (_label, raw) => {
        arrangeServices()
        const query =
            raw === undefined ? { page: 1, limit: 10 } : { page: 1, limit: 10, userId: raw }
        expect(await call((c) => LlmUsageController.getTextUsage(c, USER_7), { query })).toBe(200)
        expect(
            firstArg(
                mocks.getTextUsage,
                (a) => (a[0] as { filter: { userId?: UserId } }).filter.userId,
            ),
        ).toBeUndefined()
    })

    it('llm usage ?userId=42 filters by user 42', async () => {
        arrangeServices()
        await call((c) => LlmUsageController.getTextUsage(c, USER_7), {
            query: { page: 1, limit: 10, userId: '42' },
        })
        expect(
            firstArg(
                mocks.getTextUsage,
                (a) => (a[0] as { filter: { userId?: UserId } }).filter.userId,
            ),
        ).toBe(42n)
    })
})

import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

import type { NormalizedEmail } from '#app/shared/domain/email.js'
import { uid } from '../../../test-support/ids.js'
import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

// The admin reads of the usage log on real PostgreSQL, through the service the controller calls:
// a page and its total answer the same filter, and the stats add up what was written.
describeIf(hasPg)('llmUsageQueryService on PostgreSQL', async () => {
    const { db, pool } = await import('#database/db.js')
    const { users } = await import('#database/schema.js')
    const { llmTextUsage } = await import('#database/modules/ai.js')
    const { llmUsageRepository } = await import('#app/modules/ai/usage/llm-usage-repository.js')
    const { llmUsageQueryService } = await import('./llm-usage-query-service.js')

    const run = `${String(Date.now())}-${String(process.pid)}`
    const model = `usage-query-${run}`
    let userId = uid(0)

    beforeAll(async () => {
        const [user] = await db
            .insert(users)
            .values({
                name: 'usage query',
                email: `usage-query-${run}@example.test` as NormalizedEmail,
            })
            .returning({ id: users.id })
        userId = user?.id ?? uid(0)
        const base = { model, finalPrompt: 'p', completionTokens: null }
        // Two calls of the user in 2001, one in 2002, one system call (no user) now.
        await llmUsageRepository.insertText({
            ...base,
            userId,
            feature: 'SUPPORT_CHAT',
            promptTokens: 10,
            totalTokens: 15,
            createdAt: new Date('2001-01-10T00:00:00Z'),
        })
        await llmUsageRepository.insertText({
            ...base,
            userId,
            feature: 'PROMPT_TEST',
            promptTokens: 4,
            totalTokens: 4,
            tokensEstimated: true,
            status: 'aborted',
            createdAt: new Date('2001-02-10T00:00:00Z'),
        })
        await llmUsageRepository.insertText({
            ...base,
            userId,
            feature: 'SUPPORT_CHAT',
            promptTokens: 3,
            totalTokens: 5,
            createdAt: new Date('2002-01-10T00:00:00Z'),
        })
        await llmUsageRepository.insertText({
            ...base,
            userId: null,
            feature: 'SUPPORT_EMBEDDING',
            promptTokens: 7,
            totalTokens: 7,
            createdAt: new Date(),
        })
    })

    afterAll(async () => {
        await db.delete(llmTextUsage).where(eq(llmTextUsage.model, model))
        await db.delete(users).where(eq(users.id, userId))
        await pool.end()
    })

    it('a user filter answers only that user, newest first, with the same total', async () => {
        const { rows, total } = await llmUsageQueryService.getTextUsage({
            limit: 10,
            offset: 0,
            filter: { userId },
        })

        expect(total).toBe(3)
        expect(rows.map((row) => [row.userId, row.feature, row.totalTokens])).toEqual([
            [userId, 'SUPPORT_CHAT', 5],
            [userId, 'PROMPT_TEST', 4],
            [userId, 'SUPPORT_CHAT', 15],
        ])
    })

    it('a date range narrows the rows and the total alike; a page keeps the total', async () => {
        const filter = {
            userId,
            dateFrom: new Date('2001-01-01T00:00:00Z'),
            dateTo: new Date('2001-12-31T23:59:59Z'),
        }

        const all = await llmUsageQueryService.getTextUsage({ limit: 10, offset: 0, filter })
        expect(all.total).toBe(2)
        expect(all.rows.map((row) => row.feature)).toEqual(['PROMPT_TEST', 'SUPPORT_CHAT'])

        const page = await llmUsageQueryService.getTextUsage({ limit: 1, offset: 1, filter })
        expect(page.total).toBe(2)
        expect(page.rows.map((row) => row.feature)).toEqual(['SUPPORT_CHAT'])

        const feature = await llmUsageQueryService.getTextUsage({
            limit: 10,
            offset: 0,
            filter: { ...filter, feature: 'SUPPORT_CHAT' },
        })
        expect(feature.total).toBe(1)
        expect(feature.rows.map((row) => row.totalTokens)).toEqual([15])
    })

    it('the stats add up the written calls per model and feature', async () => {
        const { text } = await llmUsageQueryService.getStats()
        const ofModel = text
            .filter((row) => row.model === model)
            .sort((a, b) => a.feature.localeCompare(b.feature))

        expect(ofModel).toEqual([
            {
                model,
                feature: 'PROMPT_TEST',
                totalCalls: 1,
                totalTokens: 0,
                estimatedTokens: 4,
                callsWithoutUsage: 1,
                abortedCalls: 1,
                failedCalls: 0,
            },
            {
                model,
                feature: 'SUPPORT_CHAT',
                totalCalls: 2,
                totalTokens: 20,
                estimatedTokens: 0,
                callsWithoutUsage: 0,
                abortedCalls: 0,
                failedCalls: 0,
            },
            {
                model,
                feature: 'SUPPORT_EMBEDDING',
                totalCalls: 1,
                totalTokens: 7,
                estimatedTokens: 0,
                callsWithoutUsage: 0,
                abortedCalls: 0,
                failedCalls: 0,
            },
        ])
    })
})

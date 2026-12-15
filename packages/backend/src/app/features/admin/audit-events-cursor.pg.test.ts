import { eq, sql } from 'drizzle-orm'
import { afterAll, expect, it, vi } from 'vitest'

import type * as PoolOptions from '#database/pool-options.js'
import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

// The session time zone of the pool the modules below connect through. The app pins it to UTC;
// a second run pins another zone, so the page order cannot depend on it.
const zone = vi.hoisted(() => ({ value: 'UTC' }))
vi.mock('#database/pool-options.js', async (importOriginal) => {
    const actual = await importOriginal<typeof PoolOptions>()
    // Read when a pool is made: each fresh import of #database/db.js gets the zone of now.
    return {
        connectionOptions: {
            ...actual.connectionOptions,
            get options(): string {
                return `-c TimeZone=${zone.value} -c DateStyle=ISO`
            },
        },
    }
})

const STAMPS = [
    // 1 µs apart, and several on one microsecond with different ids, so page borders fall
    // between neighbours a microsecond apart and inside one microsecond.
    '2026-11-20 10:00:00.000003',
    '2026-11-20 10:00:00.000002',
    '2026-11-20 10:00:00.000002',
    '2026-11-20 10:00:00.000002',
    '2026-11-20 10:00:00.000001',
    '2026-11-20 10:00:00.000001',
    '2026-11-20 10:00:00',
] as const

interface Seen {
    id: bigint
    occurredAt: string
}

/**
 * Fresh modules on a fresh pool in `timeZone`: inserts the events of STAMPS under their own target
 * and reads every page of 2 through the service (keyset cursor). Returns the rows in page order.
 */
async function pagesIn(timeZone: string): Promise<{ zoneOfPool: string; seen: Seen[] }> {
    zone.value = timeZone
    vi.resetModules()
    const { db, pool } = await import('#database/db.js')
    const { auditEvents } = await import('#database/schema.js')
    const { auditEventsRepository } = await import('#app/shared/audit/audit-events-repository.js')
    const { auditEventsQueryService } = await import('./audit-events-query-service.js')
    const targetId = `cursor-${timeZone}-${String(Date.now())}`
    try {
        const zoneRow = await db.execute<{ tz: string }>(
            sql`SELECT current_setting('TimeZone') AS tz`,
        )
        await auditEventsRepository.insert(
            STAMPS.map((occurredAt) => ({
                occurredAt,
                actorKind: 'system' as const,
                action: 'user.admin.created',
                targetType: 'user',
                targetId,
                metadata: { source: 'seed' },
            })),
            db,
        )
        const seen: Seen[] = []
        let cursor: string | undefined
        for (let page = 0; page < 20; page++) {
            const result = await auditEventsQueryService.list({
                targetId,
                limit: 2,
                ...(cursor !== undefined && { cursor }),
            })
            if (!result.isOk()) throw new Error('expected a page')
            seen.push(
                ...result.value.items.map((item) => ({
                    id: BigInt(item.id),
                    occurredAt: item.occurredAt,
                })),
            )
            if (result.value.nextCursor === null) {
                return { zoneOfPool: zoneRow.rows[0]?.tz ?? '', seen }
            }
            cursor = result.value.nextCursor
        }
        throw new Error('too many pages')
    } finally {
        await db.delete(auditEvents).where(eq(auditEvents.targetId, targetId))
        await pool.end()
    }
}

describeIf(hasPg)('audit log cursor pages on PostgreSQL', () => {
    afterAll(() => {
        zone.value = 'UTC'
    })

    it('loses and repeats no event at microsecond borders, in UTC and in another zone alike', async () => {
        const utc = await pagesIn('UTC')
        const chatham = await pagesIn('Pacific/Chatham')

        expect(utc.zoneOfPool).toBe('UTC')
        expect(chatham.zoneOfPool).toBe('Pacific/Chatham')

        for (const run of [utc, chatham]) {
            expect(run.seen).toHaveLength(STAMPS.length)
            expect(new Set(run.seen.map((row) => row.id)).size).toBe(STAMPS.length)
            // Newest first by the stamp, microseconds kept; on one stamp the larger id first.
            expect(run.seen.map((row) => row.occurredAt)).toEqual(
                STAMPS.map((stamp) => `${stamp.replace(' ', 'T')}Z`),
            )
            const ties = run.seen.filter((row, i) => run.seen[i - 1]?.occurredAt === row.occurredAt)
            expect(ties.length).toBeGreaterThan(0)
            expect(
                ties.every((row) => {
                    const prev = run.seen[run.seen.indexOf(row) - 1]
                    return prev !== undefined && prev.id > row.id
                }),
            ).toBe(true)
        }
        // The same order and the same pages in both zones: by position, not by id.
        expect(chatham.seen.map((row) => row.occurredAt)).toEqual(
            utc.seen.map((row) => row.occurredAt),
        )
    })
})

import { randomUUID } from 'node:crypto'
import type { NormalizedEmail } from '#app/shared/domain/email.js'
import type { UserId } from '#app/shared/domain/ids.js'

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'

// The OAuth link verifications are a one-time token table of the module (app/ports): the
// auth-token-cleanup job of the base purges their expired rows like its own. Real PostgreSQL. The
// rows of this file expire in 2000, so rows other files leave behind never qualify.

const silent = vi.hoisted(() => {
    const logger = {
        error: () => undefined,
        warn: () => undefined,
        info: () => undefined,
        debug: () => undefined,
        child: (): unknown => logger,
    }
    return logger
})
vi.mock('#logger', () => ({ default: silent }))
vi.mock('#vendor/utils/logger.js', () => ({ default: silent }))

const BEFORE = new Date('2001-01-01T00:00:00Z')
const LONG_EXPIRED = new Date('2000-06-01T00:00:00Z')
const RECENTLY_EXPIRED = new Date('2001-06-01T00:00:00Z')

describeIf(hasPg)('auth token cleanup of the OAuth link verifications', async () => {
    const { db, pool } = await import('#database/db.js')
    const { sessionCheckPool } = await import('#database/session-check-db.js')
    const { users } = await import('#database/schema.js')
    const { oauthLinkVerifications } = await import('#database/modules/oauth.js')
    const { authTokenCleanupService } =
        await import('#app/features/auth/auth-token-cleanup-service.js')

    let userId = 0n as UserId
    const insert = async (expiresAt: Date): Promise<void> => {
        await db.insert(oauthLinkVerifications).values({
            userId,
            provider: 'github',
            providerUserId: '1',
            providerEmail: 'cleanup@example.test' as NormalizedEmail,
            targetEmail: 'cleanup@example.test' as NormalizedEmail,
            sessionBindingHash: 'x'.repeat(64) as never,
            tokenHash: randomUUID().replaceAll('-', '') as never,
            expiresAt,
        })
    }
    const count = async (expiresAt: Date): Promise<number> => {
        const rows = await db
            .select({ n: sql<number>`count(*)::int` })
            .from(oauthLinkVerifications)
            .where(sql`${oauthLinkVerifications.expiresAt} = ${expiresAt.toISOString()}`)
        return rows[0]?.n ?? 0
    }

    beforeAll(async () => {
        const [user] = await db
            .insert(users)
            .values({
                name: 'oauth-link-cleanup',
                email: `oauth-link-cleanup-${randomUUID()}@x.test` as NormalizedEmail,
            })
            .returning({ id: users.id })
        userId = user!.id
    })

    afterAll(async () => {
        await db.delete(users).where(sql`${users.id} = ${userId}`)
        await sessionCheckPool.end()
        await pool.end()
    })

    it('deletes the expired link verifications before the cut-off, and only those', async () => {
        await insert(LONG_EXPIRED)
        await insert(LONG_EXPIRED)
        await insert(RECENTLY_EXPIRED)

        const dry = await authTokenCleanupService.purgeExpired({ before: BEFORE, dryRun: true })
        expect(dry.matched).toBeGreaterThanOrEqual(2)

        await authTokenCleanupService.purgeExpired({ before: BEFORE, dryRun: false })

        expect(await count(LONG_EXPIRED)).toBe(0)
        expect(await count(RECENTLY_EXPIRED)).toBe(1)
    })
})

import { Result } from 'better-result'
import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it, vi } from 'vitest'

import type { NormalizedEmail } from '#app/shared/domain/email.js'
import type { UserId } from '#app/shared/domain/ids.js'
import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'

// Push and the claim of an unverified account (the `push` module through app/ports), on a real
// PostgreSQL: the claim removes the account's subscriptions in its transaction, and a
// subscription sent from a session the claim revoked is refused, also when it waited for the
// claim's row lock. Which proof hands the account over (an OAuth sign-in, a confirmed link, a
// reset by mail) is tested where that proof lives; here the claim is called directly, or its
// effect is made by hand under the user's row lock.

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

describeIf(hasPg)('push subscriptions and the claim of an account', async () => {
    const { db, pool } = await import('#database/db.js')
    const { sessionCheckPool } = await import('#database/session-check-db.js')
    const { users } = await import('#database/schema.js')
    const { pushSubscriptions } = await import('#database/modules/push.js')
    const { withTransaction } = await import('#database/transaction.js')
    const { userRepository } = await import('#app/shared/user/user-repository.js')
    const { claimLocked } = await import('#app/features/auth/index.js')
    const { pushSubscriptionService } = await import('./push-subscription-service.js')

    const now = Date.now()
    const createdUserIds: UserId[] = []
    let counter = 0

    const insertUser = async (options: { verified?: boolean } = {}) => {
        counter += 1
        const [row] = await db
            .insert(users)
            .values({
                name: `push-claim-${String(counter)}`,
                email: `push-claim-${String(counter)}-${String(now)}@gmail.com` as NormalizedEmail,
                emailVerifiedAt: options.verified === true ? new Date() : null,
            })
            .returning()
        if (row === undefined) throw new Error('user not inserted')
        createdUserIds.push(row.id)
        return row
    }
    const subscription = (label: string) => ({
        endpoint: `https://fcm.googleapis.com/fcm/send/${label}-${String(now)}-${String(counter)}`,
        p256dhKey: 'attacker-key',
        authKey: 'attacker-auth',
    })
    const devicesOf = async (userId: UserId) =>
        db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId))

    afterAll(async () => {
        for (const id of createdUserIds) await db.delete(users).where(eq(users.id, id))
        await sessionCheckPool.end()
        await pool.end()
    })

    it('the claim removes the subscriptions of the account, in its transaction', async () => {
        const attacker = await insertUser()
        await db.insert(pushSubscriptions).values({ userId: attacker.id, ...subscription('pre') })

        const outcome = await withTransaction(async (tx) => {
            const locked = await userRepository.lockById(attacker.id, tx)
            if (locked === undefined) throw new Error('user gone')
            return claimLocked(tx, locked)
        })

        expect(outcome.claimed).toBe(true)
        expect(outcome.effects?.pushSubscriptionsRemoved).toBe(1)
        expect(await devicesOf(attacker.id)).toHaveLength(0)
    })

    describe('a push subscription from a session a claim revoked', () => {
        it('is refused after the claim, and nothing is inserted', async () => {
            const attacker = await insertUser()
            // The attacker's request was authenticated with this token; the owner then claims.
            await withTransaction(async (tx) => {
                const locked = await userRepository.lockById(attacker.id, tx)
                if (locked === undefined) throw new Error('user gone')
                await claimLocked(tx, locked)
            })

            const result = await pushSubscriptionService.createSubscription(
                attacker.id,
                subscription('after-claim'),
                attacker.sessionToken,
            )

            expect(Result.isError(result) && result.error).toMatchObject({
                reason: 'session_revoked',
            })
            expect(await devicesOf(attacker.id)).toHaveLength(0)
        })

        it('waits for a claim holding the user lock, then is refused', async () => {
            const attacker = await insertUser()
            const client = await pool.connect()
            try {
                await client.query('BEGIN')
                await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [
                    attacker.id.toString(),
                ])
                let settled = false
                const pending = pushSubscriptionService
                    .createSubscription(
                        attacker.id,
                        subscription('during-claim'),
                        attacker.sessionToken,
                    )
                    .finally(() => {
                        settled = true
                    })
                await new Promise((resolve) => setTimeout(resolve, 200))
                expect(settled).toBe(false)
                // What a claim does under the lock: rotate the token, remove the devices.
                await client.query('UPDATE users SET session_token = $1 WHERE id = $2', [
                    `rotated-${String(now)}`,
                    attacker.id.toString(),
                ])
                await client.query('DELETE FROM push_subscriptions WHERE user_id = $1', [
                    attacker.id.toString(),
                ])
                await client.query('COMMIT')

                const result = await pending
                expect(Result.isError(result) && result.error).toMatchObject({
                    reason: 'session_revoked',
                })
            } finally {
                client.release()
            }
            expect(await devicesOf(attacker.id)).toHaveLength(0)
        })

        it('is written while the session is current (control)', async () => {
            const owner = await insertUser({ verified: true })

            const result = await pushSubscriptionService.createSubscription(
                owner.id,
                subscription('current'),
                owner.sessionToken,
            )

            expect(Result.isOk(result)).toBe(true)
            expect(await devicesOf(owner.id)).toHaveLength(1)
        })
    })
})

import { eq, inArray } from 'drizzle-orm'
import { afterAll, expect, it, vi } from 'vitest'

import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'
import { createFactories } from '../../../test-support/factories/index.js'
import type { NotificationId, UserId } from '#app/shared/domain/ids.js'

// The services load the session layer, which needs an application key.
vi.hoisted(() => {
    process.env['APP_KEY'] ??= 'k'.repeat(16) + '3f9a1c7e5b2d4f60'
})

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

// The notification and preference repositories on a real PostgreSQL.
describeIf(hasPg)('notification repositories on PostgreSQL', async () => {
    const { db, pool } = await import('#database/db.js')
    const factories = createFactories(import.meta.url)
    const { users, notifications, notificationPreferences } = await import('#database/schema.js')
    const { notificationRepository } = await import('./notification-repository.js')
    const { notificationCenterService } = await import('./notification-center-service.js')
    const { notificationPreferenceRepository } =
        await import('./notification-preference-repository.js')

    const created: UserId[] = []
    const newUser = async (): Promise<UserId> => {
        const row = await factories.makeUser(db)
        created.push(row.id)
        return row.id
    }
    const add = (userId: UserId, link: string | null = '/account') =>
        notificationRepository.insert({
            userId,
            category: 'security',
            kind: 'security.logout_all',
            params: {},
            link,
        })
    const addMany = async (userId: UserId, count: number): Promise<NotificationId[]> => {
        const ids: NotificationId[] = []
        for (let i = 0; i < count; i++) ids.push(await add(userId))
        return ids
    }
    const readAtOf = async (id: NotificationId): Promise<Date | null | undefined> => {
        const [row] = await db
            .select({ readAt: notifications.readAt })
            .from(notifications)
            .where(eq(notifications.id, id))
        return row?.readAt
    }

    afterAll(async () => {
        if (created.length > 0) await db.delete(users).where(inArray(users.id, created))
        await pool.end()
    })

    // The page is cut by the service (keyset cursor, takePage) over the repository's rows.
    const listPage = async (
        user: UserId,
        options: { unread: boolean; cursor: string | undefined; limit: number },
    ) => {
        const result = await notificationCenterService.list(user, options)
        if (!result.isOk()) throw new Error('expected a page')
        return result.value
    }

    it('pages newest first without gaps or repeats, the count on every page, and filters the unread', async () => {
        const user = await newUser()
        const ids = await addMany(user, 25)

        const seen: string[] = []
        let cursor: string | undefined
        let pages = 0
        for (;;) {
            const page = await listPage(user, { unread: false, cursor, limit: 10 })
            seen.push(...page.items.map((item) => item.id))
            expect(page.unreadCount).toBe(25)
            pages++
            if (page.nextCursor === null) break
            cursor = page.nextCursor
        }
        expect(pages).toBe(3)
        expect(seen).toEqual([...ids].reverse().map(String))

        await notificationRepository.markRead(user, ids[24]!)
        const unread = await listPage(user, { unread: true, cursor: undefined, limit: 50 })
        expect(unread.items).toHaveLength(24)
        expect(unread.items.every((item) => item.readAt === null)).toBe(true)
        expect(unread.nextCursor).toBeNull()
    })

    it('a page of exactly `limit` rows has no next page', async () => {
        const user = await newUser()
        await addMany(user, 10)
        const page = await listPage(user, { unread: false, cursor: undefined, limit: 10 })
        expect(page.items).toHaveLength(10)
        expect(page.nextCursor).toBeNull()
    })

    it('counts the unread up to the cap of 100', async () => {
        const user = await newUser()
        await db.insert(notifications).values(
            Array.from({ length: 150 }, () => ({
                userId: user,
                category: 'security' as const,
                kind: 'security.logout_all' as const,
                params: {},
                link: '/account',
            })),
        )
        expect(await notificationRepository.countUnread(user)).toBe(100)
        expect(await notificationRepository.countUnread(await newUser())).toBe(0)
    })

    it('markRead: own answers the link, a repeat keeps read_at, missing is null', async () => {
        const user = await newUser()
        const id = await add(user, '/account#sessions')

        expect(await notificationRepository.markRead(user, id)).toEqual({
            link: '/account#sessions',
        })
        const first = await readAtOf(id)
        expect(first).toBeInstanceOf(Date)
        await new Promise((resolve) => setTimeout(resolve, 5))
        expect(await notificationRepository.markRead(user, id)).toEqual({
            link: '/account#sessions',
        })
        expect(await readAtOf(id)).toEqual(first)

        expect(
            await notificationRepository.markRead(user, 9_000_000_000_000n as NotificationId),
        ).toBeNull()
        const withoutLink = await add(user, null)
        expect(await notificationRepository.markRead(user, withoutLink)).toEqual({ link: null })
    })

    it("markRead of another user's notification answers null and leaves it unread", async () => {
        const owner = await newUser()
        const other = await newUser()
        const id = await add(owner)

        expect(await notificationRepository.markRead(other, id)).toBeNull()
        // Not only the answer: the row itself must stay unread (a user_id kept only in the SELECT
        // would still answer null).
        expect(await readAtOf(id)).toBeNull()
        expect(await notificationRepository.countUnread(owner)).toBe(1)
    })

    it('markAllUpTo marks every id <= upTo, older pages too, and none above', async () => {
        const user = await newUser()
        const other = await newUser()
        // Another user's unread row with an id below upTo: the user filter alone keeps it unread.
        const early = await addMany(user, 6)
        const foreign = await add(other)
        const ids = [...early, ...(await addMany(user, 9))]
        const upTo = ids[11]!
        expect(foreign < upTo).toBe(true)

        expect(await notificationRepository.markAllUpTo(user, upTo)).toBe(12)
        for (const id of ids.slice(0, 12)) expect(await readAtOf(id)).toBeInstanceOf(Date)
        for (const id of ids.slice(12)) expect(await readAtOf(id)).toBeNull()
        expect(await readAtOf(foreign)).toBeNull()
        expect(await notificationRepository.countUnread(user)).toBe(3)
    })

    it('preferences: an upsert twice keeps one row with the last value', async () => {
        const user = await newUser()
        expect(await notificationPreferenceRepository.findByUserId(user)).toEqual([])

        await notificationPreferenceRepository.upsert(user, 'support', 'push', false)
        await notificationPreferenceRepository.upsert(user, 'support', 'push', true)

        expect(await notificationPreferenceRepository.findByUserId(user)).toEqual([
            { category: 'support', channel: 'push', enabled: true },
        ])
    })

    it.each([
        ['an unknown kind', { kind: 'security.unknown' }],
        ['an unknown category', { category: 'system' }],
        ['a link without a leading slash', { link: 'account' }],
    ])('refuses %s', async (_label, override) => {
        const user = await newUser()
        await expect(
            db.insert(notifications).values({
                userId: user,
                category: 'security',
                kind: 'security.logout_all',
                params: {},
                link: '/account',
                // The values the table's CHECKs refuse are outside its column types on purpose.
                ...(override as Partial<typeof notifications.$inferInsert>),
            }),
        ).rejects.toThrow()
    })

    it('refuses an unknown channel of a preference', async () => {
        const user = await newUser()
        await expect(
            // @ts-expect-error -- the value the CHECK refuses is outside the column type on purpose.
            notificationPreferenceRepository.upsert(user, 'support', 'sms', true),
        ).rejects.toThrow()
    })

    it('deleting the user deletes their notifications and preferences', async () => {
        const user = await newUser()
        await add(user)
        await notificationPreferenceRepository.upsert(user, 'support', 'push', false)

        await db.delete(users).where(eq(users.id, user))

        expect(
            await db.select().from(notifications).where(eq(notifications.userId, user)),
        ).toHaveLength(0)
        expect(
            await db
                .select()
                .from(notificationPreferences)
                .where(eq(notificationPreferences.userId, user)),
        ).toHaveLength(0)
    })
})

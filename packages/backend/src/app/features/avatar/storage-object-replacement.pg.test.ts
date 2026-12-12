import { eq, inArray } from 'drizzle-orm'
import type { NormalizedEmail } from '#app/shared/domain/email.js'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'
import { PNG_BYTES } from '../../../test-support/image-fixtures.js'
import type { UserId } from '#app/shared/domain/ids.js'

// feat-116 (R11d) on real PostgreSQL with an in-memory S3: an avatar is replaced in one order - upload the new object, swap the key in the locked row (which returns
// the key it replaced), delete that key. Whatever the interleaving, the storage ends holding
// exactly the object the row points at. The knowledge-base screenshot (module `support`) follows
// the same order: app/features/support/kb-screenshot-replacement.pg.test.ts.

const s3 = vi.hoisted(() => ({
    objects: new Map<string, number>(),
    failUpload: false,
    // When set, an upload waits until the test lets it go.
    holdUploads: 0,
    held: [] as (() => void)[],
}))
vi.mock('#vendor/utils/storage/s3.js', () => ({
    uploadToS3: async (key: string, data: Buffer) => {
        if (s3.failUpload) throw new Error('S3 upload failed')
        if (s3.holdUploads > 0) {
            s3.holdUploads -= 1
            await new Promise<void>((resolve) => {
                s3.held.push(resolve)
            })
        }
        s3.objects.set(key, data.byteLength)
    },
    deleteFromS3: (key: string) => {
        s3.objects.delete(key)
        return Promise.resolve()
    },
    buildObjectKey: (key: string) => key,
}))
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

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (condition: () => boolean): Promise<void> => {
    for (let i = 0; i < 300 && !condition(); i += 1) await sleep(5)
    if (!condition()) throw new Error('condition not reached')
}
const png = { filename: 'a.png', type: 'image/png', data: PNG_BYTES } as never
const objectsUnder = (prefix: string): string[] =>
    [...s3.objects.keys()].filter((key) => key.startsWith(prefix)).sort()

// An error PostgreSQL answered (it carries a SQLSTATE): the transaction rolled back.
const pgRejection = (): Error =>
    Object.assign(new Error('could not serialize access due to concurrent update'), {
        code: '40001',
        severity: 'ERROR',
    })

describeIf(hasPg)('storage object replacement (feat-116)', async () => {
    const { db, pool } = await import('#database/db.js')
    const { sessionCheckPool } = await import('#database/session-check-db.js')
    const { users } = await import('#database/schema.js')
    const { userRepository } = await import('#app/shared/user/user-repository.js')
    const { avatarService } = await import('#app/features/avatar/avatar-service.js')

    const run = `${String(Date.now())}-${String(process.pid)}`
    const userIds: UserId[] = []
    let counter = 0

    afterEach(() => {
        vi.restoreAllMocks()
        s3.failUpload = false
        s3.holdUploads = 0
        for (const release of s3.held.splice(0)) release()
    })

    afterAll(async () => {
        if (userIds.length > 0) await db.delete(users).where(inArray(users.id, userIds))
        await sessionCheckPool.end()
        await pool.end()
    })

    // ---- Avatar --------------------------------------------------------------------------

    const newUser = async () => {
        counter += 1
        const [row] = await db
            .insert(users)
            .values({
                name: 'avatar',
                email: `avatar-${run}-${String(counter)}@example.test` as NormalizedEmail,
            })
            .returning()
        if (row === undefined) throw new Error('user not inserted')
        userIds.push(row.id)
        return row
    }
    const avatarKey = async (id: UserId): Promise<string | null> => {
        const [row] = await db.select({ key: users.avatar }).from(users).where(eq(users.id, id))
        return row?.key ?? null
    }
    const expectAvatarConsistent = async (id: UserId): Promise<void> => {
        const key = await avatarKey(id)
        expect(objectsUnder(`avatars/${String(id)}/`)).toEqual(key === null ? [] : [key])
    }

    describe('avatar', () => {
        it('two parallel uploads leave one object, the one the row points at', async () => {
            const user = await newUser()
            await avatarService.uploadAvatar(user.id, png, user.sessionToken)

            s3.holdUploads = 2
            const both = Promise.all([
                avatarService.uploadAvatar(user.id, png, user.sessionToken),
                avatarService.uploadAvatar(user.id, png, user.sessionToken),
            ])
            await until(() => s3.held.length === 2)
            for (const release of s3.held.splice(0)) release()
            const results = await both

            expect(results.every((result) => result.isOk())).toBe(true)
            await expectAvatarConsistent(user.id)
            expect(objectsUnder(`avatars/${String(user.id)}/`)).toHaveLength(1)
        })

        // PostgreSQL answered with an error (a SQLSTATE): the transaction rolled back.
        it('a database rejection after the upload takes the new object back, the old stays', async () => {
            const user = await newUser()
            await avatarService.uploadAvatar(user.id, png, user.sessionToken)
            const before = await avatarKey(user.id)
            vi.spyOn(userRepository, 'replaceAvatarIfSessionToken').mockRejectedValueOnce(
                pgRejection(),
            )

            await expect(
                avatarService.uploadAvatar(user.id, png, user.sessionToken),
            ).rejects.toThrow('could not serialize access')

            expect(await avatarKey(user.id)).toBe(before)
            await expectAvatarConsistent(user.id)
        })

        it('a swap that committed but answered with an error keeps the new object', async () => {
            const user = await newUser()
            await avatarService.uploadAvatar(user.id, png, user.sessionToken)
            const swap = userRepository.replaceAvatarIfSessionToken.bind(userRepository)
            vi.spyOn(userRepository, 'replaceAvatarIfSessionToken').mockImplementationOnce(
                async (...args) => {
                    await swap(...args)
                    throw new Error('connection lost on COMMIT')
                },
            )

            await expect(
                avatarService.uploadAvatar(user.id, png, user.sessionToken),
            ).rejects.toThrow('connection lost on COMMIT')

            const key = await avatarKey(user.id)
            expect(key).not.toBeNull()
            expect(objectsUnder(`avatars/${String(user.id)}/`)).toContain(key)
        })

        it('a swap that failed without an answer from PostgreSQL keeps the new object', async () => {
            const user = await newUser()
            await avatarService.uploadAvatar(user.id, png, user.sessionToken)
            const swap = userRepository.replaceAvatarIfSessionToken.bind(userRepository)
            let lateCommit: () => Promise<unknown> = () => Promise.resolve()
            vi.spyOn(userRepository, 'replaceAvatarIfSessionToken').mockImplementationOnce(
                (...args) => {
                    lateCommit = () => swap(...args)
                    return Promise.reject(new Error('Query read timeout'))
                },
            )

            await expect(
                avatarService.uploadAvatar(user.id, png, user.sessionToken),
            ).rejects.toThrow('Query read timeout')
            await lateCommit()

            const key = await avatarKey(user.id)
            expect(objectsUnder(`avatars/${String(user.id)}/`)).toContain(key)
        })

        it('a removal that read the old key before an upload finished leaves no orphan', async () => {
            const user = await newUser()
            await avatarService.uploadAvatar(user.id, png, user.sessionToken)

            let resume: () => void = () => undefined
            const gate = new Promise<void>((resolve) => {
                resume = resolve
            })
            const read = userRepository.findById.bind(userRepository)
            vi.spyOn(userRepository, 'findById').mockImplementationOnce(async (userId) => {
                const row = await read(userId)
                await gate
                return row
            })
            const removal = avatarService.deleteAvatar(user.id, user.sessionToken)
            await sleep(20)
            expect((await avatarService.uploadAvatar(user.id, png, user.sessionToken)).isOk()).toBe(
                true,
            )
            resume()
            expect((await removal).isOk()).toBe(true)

            expect(await avatarKey(user.id)).toBeNull()
            await expectAvatarConsistent(user.id)
        })
    })
})

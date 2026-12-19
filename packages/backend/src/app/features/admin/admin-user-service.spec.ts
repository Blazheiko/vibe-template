import { beforeEach, describe, expect, it, vi } from 'vitest'
import { uid } from '../../../test-support/ids.js'

const listAdminUsers = vi.fn()
vi.mock('#app/shared/user/user-repository.js', () => ({
    userRepository: { listAdminUsers },
}))

const { adminUserService } = await import('./admin-user-service.js')
const { encodeCursor } = await import('#vendor/utils/db/keyset.js')

const pageOf = async (query: Parameters<typeof adminUserService.listUsers>[0]) => {
    const result = await adminUserService.listUsers(query)
    if (!result.isOk()) throw new Error('expected a page')
    return result.value
}

const row = (id: number) => ({
    id: BigInt(id),
    name: `User ${String(id)}`,
    email: `u${String(id)}@example.test`,
    createdAt: new Date(id * 1000),
    role: 'user' as const,
    emailVerifiedAt: null,
})

beforeEach(() => {
    vi.clearAllMocks()
})

describe('adminUserService.listUsers', () => {
    it('passes the filters through, asking for one row more than the page, and maps rows to the response shape', async () => {
        listAdminUsers.mockResolvedValue({
            items: [
                {
                    id: 5n,
                    name: 'Ann',
                    email: 'ann@example.test',
                    createdAt: new Date(0),
                    role: 'kb_editor',
                    emailVerifiedAt: new Date(0),
                },
                {
                    id: 6n,
                    name: 'Bob',
                    email: null,
                    createdAt: new Date(1000),
                    role: 'user',
                    emailVerifiedAt: null,
                },
            ],
            total: 2,
        })

        const result = await pageOf({
            userId: uid(5),
            role: 'kb_editor',
            limit: 10,
        })

        expect(listAdminUsers).toHaveBeenCalledWith({
            userId: uid(5),
            role: 'kb_editor',
            limit: 11,
        })
        // Strict: a key the answer does not declare fails even with an undefined value.
        expect(result).toStrictEqual({
            items: [
                {
                    id: '5',
                    name: 'Ann',
                    email: 'ann@example.test',
                    registeredAt: '1970-01-01T00:00:00.000Z',
                    role: 'kb_editor',
                    emailVerified: true,
                },
                {
                    id: '6',
                    name: 'Bob',
                    email: '',
                    registeredAt: '1970-01-01T00:00:01.000Z',
                    role: 'user',
                    emailVerified: false,
                },
            ],
            total: 2,
            nextCursor: null,
        })
    })

    it('a column the list does not name never reaches the answer', async () => {
        listAdminUsers.mockResolvedValue({
            items: [{ ...row(7), phone: '+380501234567', password: 'hash', sessionToken: 'token' }],
            total: 1,
        })
        const [item] = (await pageOf({ userId: uid(1) })).items
        expect(Object.keys(item ?? {}).sort()).toEqual([
            'email',
            'emailVerified',
            'id',
            'name',
            'registeredAt',
            'role',
        ])
    })

    // The extra row is the sign of a next page and is not part of this one.
    it('cuts the extra row off and hands out the id of the last user as the cursor', async () => {
        listAdminUsers.mockResolvedValue({ items: [row(9), row(8), row(7)], total: 40 })

        const result = await pageOf({ limit: 2 })

        expect(result.items.map((item) => item.id)).toEqual(['9', '8'])
        expect(result).toMatchObject({
            total: 40,
            nextCursor: encodeCursor('admin-users.v1', ['8']),
        })
    })

    it('passes the position of the cursor of the previous page to the repository', async () => {
        listAdminUsers.mockResolvedValue({ items: [row(7)], total: 40 })

        await pageOf({ limit: 2, cursor: encodeCursor('admin-users.v1', ['8']) })

        expect(listAdminUsers).toHaveBeenCalledWith({ limit: 3, cursor: uid(8) })
    })

    it.each([
        ['a bare id (the format before the keyset cursor)', '8'],
        ['garbage', '!!!'],
        ['another version', encodeCursor('admin-users.v2', ['8'])],
        ['a cursor of the connection history', encodeCursor('online-history.v1', ['8'])],
        ['an id PostgreSQL cannot hold', encodeCursor('admin-users.v1', ['9223372036854775808'])],
    ])('answers %s with 400 invalid_cursor before the repository', async (_, cursor) => {
        const result = await adminUserService.listUsers({ limit: 2, cursor })
        expect(result.isErr() && result.error).toMatchObject({
            _tag: 'BadRequest',
            reason: 'invalid_cursor',
        })
        expect(listAdminUsers).not.toHaveBeenCalled()
    })

    it.each([
        [undefined, 101],
        [0, 2],
        [-5, 2],
        [200, 201],
        [5000, 201],
    ])('keeps the page between 1 and 200 rows: limit %s reads %i', async (limit, read) => {
        listAdminUsers.mockResolvedValue({ items: [], total: 0 })

        await adminUserService.listUsers(limit === undefined ? {} : { limit })

        expect(listAdminUsers).toHaveBeenCalledWith(expect.objectContaining({ limit: read }))
    })
})

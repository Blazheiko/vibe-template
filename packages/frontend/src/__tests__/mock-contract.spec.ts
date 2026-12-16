import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { adminContracts, notificationContracts } from 'shared/contracts'
import type { AdminUserListResponse } from 'shared/responses'

import { mockContract, mockPathOf, type Wire } from '../../e2e/mock/mock-contract'
import type { Api } from '../../e2e/mock/support'

// feat-470: the fake answer of a route by its contract. The helper imports no Playwright runtime,
// so it is tested here; that the fixtures match the schemas is e2e-fixtures.spec.ts.

const fakeApi = () => {
    const answer = vi.fn<Api['answer']>(() => Promise.resolve())
    return { api: { answer } as unknown as Api, answer }
}

describe('mockPathOf', () => {
    it('is the path under /api, without the leading slash', () => {
        expect(mockPathOf('/admin/users')).toBe('admin/users')
    })

    it('fills the :params, encoded as the client encodes them', () => {
        expect(mockPathOf('/admin/users/:id/role', { id: '7' })).toBe('admin/users/7/role')
        expect(mockPathOf('/admin/online-users/:id', { id: 'a/b?c' })).toBe(
            'admin/online-users/a%2Fb%3Fc',
        )
    })

    it('asks for any query with `true`, or for the query it names', () => {
        expect(mockPathOf('/admin/users', {}, true)).toBe('admin/users?*')
        expect(mockPathOf('/notifications', {}, 'cursor=c1')).toBe('notifications?cursor=c1')
        expect(mockPathOf('/admin/users', {}, false)).toBe('admin/users')
        expect(mockPathOf('/admin/audit-events', {}, 'optional')).toBe('admin/audit-events*')
    })

    it('fails for a :param nobody gave', () => {
        expect(() => mockPathOf('/admin/users/:id/role', {})).toThrow('no value for :id')
    })
})

describe('mockContract', () => {
    it('answers the path and the method of the contract', async () => {
        const { api, answer } = fakeApi()
        await mockContract(
            api,
            adminContracts.setUserRole,
            { status: 'success', user: { id: '7', role: 'kb_editor' }, changed: true },
            { params: { id: '7' } },
        )
        expect(answer).toHaveBeenCalledWith(
            'admin/users/7/role',
            200,
            { status: 'success', user: { id: '7', role: 'kb_editor' }, changed: true },
            { method: 'PATCH' },
        )
    })

    it('passes the status, the delay, the hook and the query', async () => {
        const { api, answer } = fakeApi()
        const onRequest = vi.fn()
        await mockContract(
            api,
            adminContracts.users,
            { status: 'error', code: 'forbidden', message: 'No' },
            { status: 403, delayMs: 50, onRequest, query: true },
        )
        expect(answer).toHaveBeenCalledWith('admin/users?*', 403, expect.anything(), {
            method: 'GET',
            delayMs: 50,
            onRequest,
        })
    })

    it('is typed by the contract: ids are plain text, a missing param or an unknown field does not compile', () => {
        type Users = Wire<AdminUserListResponse>
        expectTypeOf<
            Extract<Users, { status: 'success' }>['items'][number]['id']
        >().toEqualTypeOf<string>()

        // Never run: only compiled.
        const compileOnly = (api: Api): void => {
            // @ts-expect-error the route has `:id`, the options are required
            void mockContract(api, adminContracts.setUserRole, { status: 'success' })
            void mockContract(api, notificationContracts.unreadCount, {
                status: 'success',
                // @ts-expect-error `nonsense` is not in the response
                nonsense: 1,
                unreadCount: 1,
            })
        }
        expect(compileOnly).toBeTypeOf('function')
    })
})

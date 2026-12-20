import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { adminContracts, notificationContracts } from 'shared/contracts'
import type { AdminUserListResponse } from 'shared/responses'

import {
    matchesContractUrl,
    mockContract,
    mockContractError,
    mockPathOf,
    type Wire,
} from '../../e2e/mock/mock-contract'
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

    it('matches the full path under a custom prefix and checks the query separately', () => {
        const path = '/v2/backend/admin/users'
        const matches = (suffix: string, query: boolean | string) =>
            matchesContractUrl(new URL('https://example.test' + path + suffix), path, query)
        expect(matches('', 'optional')).toBe(true)
        expect(matches('?cursor=c1', 'optional')).toBe(true)
        expect(matches('-online', 'optional')).toBe(false)
        expect(matches('/7', 'optional')).toBe(false)
        expect(matches('?cursor=c1', true)).toBe(true)
        expect(matches('', true)).toBe(false)
        expect(matches('', false)).toBe(true)
        expect(matches('?cursor=c1', false)).toBe(false)
        expect(matches('?cursor=c1', 'cursor=c1')).toBe(true)
        expect(matches('?cursor=c2', 'cursor=c1')).toBe(false)
    })

    it('allows a wildcard id to match exactly one non-empty segment', () => {
        const path = '/api/' + mockPathOf('/notifications/:id/read', { id: '*' })
        const matches = (id: string) =>
            matchesContractUrl(
                new URL(`https://example.test/api/notifications/${id}/read`),
                path,
                false,
            )
        expect(matches('68')).toBe(true)
        expect(matches('')).toBe(false)
        expect(matches('68/extra')).toBe(false)
    })

    it('fails for a :param nobody gave', () => {
        expect(() => mockPathOf('/admin/users/:id/role', {})).toThrow('no value for :id')
    })
})

describe('mockContract', () => {
    it('keeps optional queries exact to the contract pathname', async () => {
        const { api, answer } = fakeApi()
        await mockContract(
            api,
            adminContracts.users,
            { status: 'success', items: [], total: 0, nextCursor: null },
            { query: 'optional' },
        )
        expect(answer).toHaveBeenCalledWith(
            'admin/users',
            200,
            { status: 'success', items: [], total: 0, nextCursor: null },
            { method: 'GET', queryMatch: 'optional' },
        )
    })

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
            { method: 'PATCH', queryMatch: false },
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
        expect(answer).toHaveBeenCalledWith('admin/users', 403, expect.anything(), {
            method: 'GET',
            queryMatch: true,
            delayMs: 50,
            onRequest,
        })
    })

    it('answers only as many requests as `times` says', async () => {
        const { api, answer } = fakeApi()
        await mockContract(
            api,
            adminContracts.setUserRole,
            { status: 'success', user: { id: '7', role: 'kb_editor' }, changed: true },
            { params: { id: '7' }, times: 1 },
        )
        expect(answer).toHaveBeenCalledWith('admin/users/7/role', 200, expect.anything(), {
            method: 'PATCH',
            queryMatch: false,
            times: 1,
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

describe('mockContractError', () => {
    it('answers the route of the contract with the error status and the canonical body', async () => {
        const { api, answer } = fakeApi()
        const error = {
            status: 'error' as const,
            code: 'conflict' as const,
            message: 'Last admin',
            reason: 'last_admin',
        }
        await mockContractError(api, adminContracts.setUserRole, 409, error, {
            params: { id: '7' },
            times: 1,
        })
        expect(answer).toHaveBeenCalledWith('admin/users/7/role', 409, error, {
            method: 'PATCH',
            queryMatch: false,
            times: 1,
        })
    })

    it('refuses a status that is not an error', () => {
        const { api } = fakeApi()
        expect(() =>
            mockContractError(api, notificationContracts.unreadCount, 200, {
                status: 'error',
                code: 'internal_error',
                message: 'x',
            }),
        ).toThrow('200 is not an error status')
    })
})

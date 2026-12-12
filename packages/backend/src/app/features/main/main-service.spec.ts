import { Result } from 'better-result'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SessionInfo } from '#vendor/types/types.js'
import { uid } from '../../../test-support/ids.js'

// The route's group authenticated the user: the service reads that user, not the id the session
// record holds, and keeps the answers of a request without a session record.

const { findById, generateWsToken, getProfile } = vi.hoisted(() => ({
    findById: vi.fn(),
    generateWsToken: vi.fn(),
    getProfile: vi.fn(),
}))
vi.mock('#app/shared/user/user-repository.js', () => ({
    userRepository: { findById },
}))
vi.mock('#app/shared/auth/generate-ws-token-service.js', () => ({ generateWsToken }))
vi.mock('#app/services/communication/get-ws-url-service.js', () => ({
    getWsUrl: () => 'ws://localhost/api/websocket',
}))
vi.mock('#app/features/account/index.js', () => ({ accountService: { getProfile } }))

const { mainService } = await import('./main-service.js')

const sessionInfo = (data: SessionInfo['data'] = {}): SessionInfo => ({
    id: 's1',
    data: { userId: '9', userToken: 'u1', ...data },
    createdAt: '',
})

const user = {
    id: 7n,
    email: 'ann@example.com',
    phone: null,
    emailVerifiedAt: null,
    avatar: null,
    role: 'user',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
}
const profile = {
    name: 'Ann',
    preferences: { locale: null, timeZone: null, theme: null, colorTheme: null, fontSize: null },
    revision: '3',
}

beforeEach(() => {
    vi.clearAllMocks()
    findById.mockResolvedValue(user)
    generateWsToken.mockResolvedValue('ws-token')
    getProfile.mockResolvedValue(Result.ok(profile))
})

describe('mainService.init', () => {
    it('answers the state of the user it is given', async () => {
        const result = await mainService.init(sessionInfo(), uid(7))

        expect(findById).toHaveBeenCalledWith(7n)
        expect(getProfile).toHaveBeenCalledWith(7n)
        expect(generateWsToken).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), '7')
        expect(Result.isOk(result) && result.value).toMatchObject({
            user: { id: '7', name: 'Ann', revision: '3' },
            wsUrl: 'ws://localhost/api/websocket',
            wsToken: 'ws-token',
        })
    })

    it('a recovery session gets no WebSocket token and its recovery state', async () => {
        const recovery = { expiresAt: '2026-12-08T10:00:00.000Z', replacementFactor: 'totp' }
        const result = await mainService.init(
            sessionInfo({ auth: { recovery } } as unknown as SessionInfo['data']),
            uid(7),
        )

        expect(generateWsToken).not.toHaveBeenCalled()
        expect(Result.isOk(result) && result.value).toMatchObject({
            wsToken: null,
            wsUrl: '',
            recovery: { expiresAt: '2026-12-08T10:00:00.000Z', replaced: true },
        })
    })

    it('a recovery session without a replacement factor is not replaced', async () => {
        const recovery = { expiresAt: '2026-12-08T10:00:00.000Z' }
        const result = await mainService.init(
            sessionInfo({ auth: { recovery } } as unknown as SessionInfo['data']),
            uid(7),
        )

        expect(Result.isOk(result) && result.value).toMatchObject({
            recovery: { expiresAt: '2026-12-08T10:00:00.000Z', replaced: false },
        })
    })

    it('a session without recovery has no recovery field', async () => {
        const result = await mainService.init(sessionInfo(), uid(7))

        expect(Result.isOk(result) && 'recovery' in result.value).toBe(false)
    })

    it('hands over the CSRF token of the session, and none when it holds no valid one', async () => {
        const csrfToken = 'c'.repeat(43)
        const withToken = await mainService.init(sessionInfo({ csrfToken }), uid(7))
        const withoutToken = await mainService.init(sessionInfo(), uid(7))

        expect(Result.isOk(withToken) && withToken.value.csrfToken).toBe(csrfToken)
        expect(Result.isOk(withoutToken) && 'csrfToken' in withoutToken.value).toBe(false)
    })

    it('a user deleted between the user and the profile reads is an expired session (401)', async () => {
        getProfile.mockResolvedValue(
            Result.err({ _tag: 'NotFound', resource: 'User', message: 'x' }),
        )

        const result = await mainService.init(sessionInfo(), uid(7))

        expect(Result.isError(result) && result.error._tag).toBe('Unauthorized')
    })

    it('a user deleted since sign-in is an expired session (401)', async () => {
        findById.mockResolvedValue(undefined)

        const result = await mainService.init(sessionInfo(), uid(7))

        expect(Result.isError(result) && result.error._tag).toBe('Unauthorized')
    })

    it('without a session record answers 404', async () => {
        const result = await mainService.init(null, uid(7))

        expect(Result.isError(result) && result.error._tag).toBe('NotFound')
        expect(findById).not.toHaveBeenCalled()
    })
})

describe('mainService.updateWsToken', () => {
    it('issues the token for the user it is given', async () => {
        const result = await mainService.updateWsToken(sessionInfo(), uid(7))

        expect(generateWsToken).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), '7')
        expect(Result.isOk(result) && result.value).toEqual({
            wsUrl: 'ws://localhost/api/websocket',
            wsToken: 'ws-token',
        })
    })

    it('without a session record answers 401', async () => {
        const result = await mainService.updateWsToken(null, uid(7))

        expect(Result.isError(result) && result.error._tag).toBe('Unauthorized')
        expect(generateWsToken).not.toHaveBeenCalled()
    })
})

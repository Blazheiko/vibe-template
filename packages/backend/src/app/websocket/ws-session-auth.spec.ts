import { beforeEach, describe, expect, it, vi } from 'vitest'

import { RedisUnavailableError } from '#vendor/utils/network/errors/redis-unavailable-error.js'

const logger = vi.hoisted(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
}))
vi.mock('#logger', () => ({ default: logger }))

const redis = vi.hoisted(() => ({
    get: vi.fn(),
    getdel: vi.fn(),
    expire: vi.fn(),
    del: vi.fn(),
    set: vi.fn(),
    eval: vi.fn(),
}))
const withRedis = vi.hoisted(() => vi.fn(async <T>(op: () => Promise<T>): Promise<T> => op()))
vi.mock('#database/redis.js', () => ({ default: redis, withRedis }))

const checkSessionToken = vi.hoisted(() => vi.fn())
vi.mock('#app/services/auth/session-token-check.js', () => ({ checkSessionToken }))

const { wsSessionAuth } = await import('./ws-session-auth.js')
const { generateWsToken } = await import('#app/services/auth/generate-ws-token-service.js')

const TOKEN_DATA = JSON.stringify({ sessionId: 's1', userId: '1', userToken: 'u1' })
const DAY_MS = 24 * 60 * 60_000
const SESSION_DATA = JSON.stringify({
    id: 's1',
    data: { userId: '1', userToken: 'u1' },
    createdAt: new Date().toISOString(),
})

/** feat-320: the record was deleted by the compare-and-delete of the value refused, not a DEL. */
const expectDeletedIfUnchanged = (raw: string, publicId = ''): void => {
    expect(redis.del).not.toHaveBeenCalled()
    const [script, keyCount, ...rest] = redis.eval.mock.calls[0] as unknown[]
    expect(String(script)).toContain("redis.call('GET', KEYS[1]) ~= ARGV[1]")
    expect(keyCount).toBe(3)
    expect(rest).toEqual(['session:u1:s1', 'session_index:u1', 'session_meta:u1', raw, publicId])
}

beforeEach(() => {
    vi.clearAllMocks()
    withRedis.mockImplementation(async (op) => op())
    checkSessionToken.mockResolvedValue('ok')
})

describe('verifyUpgradeToken', () => {
    // feat-270 (plan Р13, T15): the record's userId is read by parseUserId, before the session.
    it.each([['abc'], ['0'], ['007'], [' 1'], [7], [null]])(
        'missing for a token record whose userId is %j, without a session lookup',
        async (userId) => {
            redis.getdel.mockResolvedValueOnce(
                JSON.stringify({ sessionId: 's1', userId, userToken: 'u1' }),
            )
            redis.get.mockResolvedValue(
                JSON.stringify({ id: 's1', data: { userId }, createdAt: new Date().toISOString() }),
            )
            await expect(wsSessionAuth.verifyUpgradeToken('t')).resolves.toEqual({
                kind: 'missing',
            })
            expect(redis.get).not.toHaveBeenCalled()
            expect(checkSessionToken).not.toHaveBeenCalled()
        },
    )

    // feat-325: a token record that is not a JSON object is the same as one with invalid fields:
    // a warning and no socket, not a TypeError logged as an error.
    it.each([['null'], ['42'], ['"text"'], ['[]'], ['{not json']])(
        'missing for a token record %s, with a warning and no session lookup',
        async (raw) => {
            redis.getdel.mockResolvedValueOnce(raw)
            await expect(wsSessionAuth.verifyUpgradeToken('t')).resolves.toEqual({
                kind: 'missing',
            })
            expect(logger.warn).toHaveBeenCalledWith(
                expect.anything(),
                'verifyUpgradeToken: invalid token data',
            )
            expect(logger.error).not.toHaveBeenCalled()
            expect(redis.get).not.toHaveBeenCalled()
        },
    )

    it('ok when token and session match', async () => {
        redis.getdel.mockResolvedValueOnce(TOKEN_DATA)
        redis.get.mockResolvedValueOnce(SESSION_DATA)
        await expect(wsSessionAuth.verifyUpgradeToken('t')).resolves.toEqual({
            kind: 'ok',
            sessionId: 's1',
            userId: '1',
            userToken: 'u1',
        })
    })

    // feat-315: the session record goes through the decoder the HTTP storage uses; a record of
    // another shape opens no socket and costs no sessionToken lookup.
    it.each([
        ['data that is not an object', { data: 'x' }],
        ['an auth state of another shape', { data: { userId: '1', auth: { v: 1, aal: 9 } } }],
        ['a pending flag as text', { data: { userId: '1', pending: 'no' } }],
        ['a numeric createdAt', { createdAt: Date.now() }],
        // feat-320: the record must be the one its key names.
        ['the id of another session', { id: 's2' }],
        ['another user token', { data: { userId: '1', userToken: 'u2' } }],
        ['no user token (an anonymous record)', { data: { userId: '1' } }],
    ])('missing for a session record with %s', async (_, override) => {
        const raw = JSON.stringify({ ...(JSON.parse(SESSION_DATA) as object), ...override })
        redis.getdel.mockResolvedValueOnce(TOKEN_DATA)
        redis.get.mockResolvedValueOnce(raw)
        redis.eval.mockResolvedValueOnce(1)
        await expect(wsSessionAuth.verifyUpgradeToken('t')).resolves.toEqual({ kind: 'missing' })
        expect(checkSessionToken).not.toHaveBeenCalled()
        // feat-318: deleted once read, as by the HTTP storage; feat-320: only while unchanged.
        expectDeletedIfUnchanged(raw)
    })

    // feat-119 (F1): the same absolute lifetime as an HTTP request (SESSION_MAX_AGE_DAYS = 30).
    it('missing for a session past its maximum age, and its record is deleted', async () => {
        const old = JSON.stringify({
            id: 's1',
            data: {
                userId: '1',
                userToken: 'u1',
                device: {
                    publicId: 'p1',
                    ip: '127.0.0.1',
                    userAgent: 'ua',
                    method: 'password',
                    signedInAt: new Date(Date.now() - 31 * DAY_MS).toISOString(),
                },
            },
            createdAt: new Date(Date.now() - 31 * DAY_MS).toISOString(),
        })
        redis.getdel.mockResolvedValueOnce(TOKEN_DATA)
        redis.get.mockResolvedValueOnce(old)
        redis.eval.mockResolvedValueOnce(1)

        await expect(wsSessionAuth.verifyUpgradeToken('t')).resolves.toEqual({ kind: 'missing' })

        expect(checkSessionToken).not.toHaveBeenCalled()
        // feat-320: with its index member, as the HTTP storage deletes one past its age.
        expectDeletedIfUnchanged(old, 'p1')
    })

    // ADR 0002: the Redis records are intact, but users.sessionToken was rotated.
    it('missing when the sessionToken was rotated, though the session record exists', async () => {
        redis.getdel.mockResolvedValueOnce(TOKEN_DATA)
        redis.get.mockResolvedValueOnce(SESSION_DATA)
        checkSessionToken.mockResolvedValue('mismatch')
        await expect(wsSessionAuth.verifyUpgradeToken('t')).resolves.toEqual({
            kind: 'missing',
        })
        expect(checkSessionToken).toHaveBeenCalledWith(1n, 'u1')
    })

    it('unavailable when the sessionToken lookup fails: no access on the Redis record alone', async () => {
        redis.getdel.mockResolvedValueOnce(TOKEN_DATA)
        redis.get.mockResolvedValueOnce(SESSION_DATA)
        checkSessionToken.mockResolvedValue('unavailable')
        await expect(wsSessionAuth.verifyUpgradeToken('t')).resolves.toEqual({
            kind: 'unavailable',
        })
    })

    it('does not look the sessionToken up when the session record is missing', async () => {
        redis.getdel.mockResolvedValueOnce(TOKEN_DATA)
        redis.get.mockResolvedValueOnce(null)
        await expect(wsSessionAuth.verifyUpgradeToken('t')).resolves.toEqual({
            kind: 'missing',
        })
        expect(checkSessionToken).not.toHaveBeenCalled()
    })

    it('missing when the token is unknown', async () => {
        redis.getdel.mockResolvedValueOnce(null)
        await expect(wsSessionAuth.verifyUpgradeToken('t')).resolves.toEqual({
            kind: 'missing',
        })
    })

    it('unavailable after the first failed command, without the session lookup', async () => {
        withRedis.mockRejectedValueOnce(new RedisUnavailableError())
        await expect(wsSessionAuth.verifyUpgradeToken('t')).resolves.toEqual({
            kind: 'unavailable',
        })
        expect(withRedis).toHaveBeenCalledTimes(1)
        expect(logger.error).not.toHaveBeenCalled()
    })

    it('unavailable when the session lookup fails', async () => {
        redis.getdel.mockResolvedValueOnce(TOKEN_DATA)
        withRedis
            .mockImplementationOnce(async (op) => op())
            .mockRejectedValueOnce(new RedisUnavailableError())
        await expect(wsSessionAuth.verifyUpgradeToken('t')).resolves.toEqual({
            kind: 'unavailable',
        })
    })

    // feat-325: a broken token record is no longer such an error (see the cases above).
    it('missing (logged) on other errors, as before', async () => {
        redis.getdel.mockResolvedValueOnce(TOKEN_DATA)
        redis.get.mockRejectedValueOnce(new Error('boom'))
        await expect(wsSessionAuth.verifyUpgradeToken('t')).resolves.toEqual({
            kind: 'missing',
        })
        expect(logger.error).toHaveBeenCalledTimes(1)
    })
})

// feat-196 (L-12): the token used to be read with GET and kept alive by every message, so it
// opened any number of connections.
describe('the WS token is consumed by the upgrade (feat-196)', () => {
    it('reads the token with GETDEL, never with GET', async () => {
        redis.getdel.mockResolvedValueOnce(TOKEN_DATA)
        redis.get.mockResolvedValueOnce(SESSION_DATA)

        await wsSessionAuth.verifyUpgradeToken('t')

        expect(redis.getdel).toHaveBeenCalledTimes(1)
        expect(redis.getdel).toHaveBeenCalledWith('auth:ws:t')
        expect(redis.get).toHaveBeenCalledTimes(1)
        expect(redis.get).not.toHaveBeenCalledWith('auth:ws:t')
    })

    it('exposes nothing that refreshes or revokes a token', () => {
        expect(Object.keys(wsSessionAuth)).toEqual(['verifyUpgradeToken'])
    })
})

describe('generateWsToken', () => {
    it('rejects with RedisUnavailableError when Redis is down', async () => {
        withRedis.mockRejectedValue(new RedisUnavailableError())
        await expect(
            generateWsToken({ id: 's1', data: { userToken: 'u1' }, createdAt: '' }, '1'),
        ).rejects.toBeInstanceOf(RedisUnavailableError)
        expect(withRedis).toHaveBeenCalledTimes(1)
    })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'

// feat-315: a ticket read back from Redis is checked before it is used. One that does not parse
// or has another shape is a gone ticket (the sign-in starts again), with one warning that never
// carries the record (it holds the session plan). The Redis-level cases, with the Lua scripts,
// are in mfa-ticket.redis.test.ts.

const logger = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }))
vi.mock('#vendor/utils/logger.js', () => ({ default: logger }))
const redis = vi.hoisted(() => ({ get: vi.fn(), eval: vi.fn() }))
const withRedis = vi.hoisted(() => vi.fn(async <T>(op: () => Promise<T>): Promise<T> => op()))
vi.mock('#database/redis.js', () => ({ default: redis, withRedis }))

const { mfaTicketStore, newTicketId } = await import('./mfa-ticket.js')

const AT = '2026-12-02T10:00:00.000Z'
const PLAN = {
    sessionId: 's-1',
    userId: '7',
    expectedUserToken: 'token-at-start-1',
    device: { publicId: 'p', ip: '1.1.1.1', userAgent: 'ua', method: 'password', signedInAt: AT },
    auth: { v: 1, amr: ['pwd', 'otp'], aal: 2, authenticatedAt: AT, verified: { pwd: AT } },
    createdAtMs: 1_800_000_000_000,
}
const TICKET = {
    v: 1,
    state: 'completing',
    userId: '7',
    userTokenAtStart: 'token-at-start-1',
    binding: 'browser-a',
    origin: { method: 'oauth', provider: 'google' },
    firstFactor: 'oauth',
    redirect: null,
    pendingOAuthLink: {
        proof: 'oauth_email_link',
        provider: 'google',
        providerUserId: 'g-1',
        providerEmail: null,
        providerName: 'N',
        providerAvatar: null,
    },
    failures: 1,
    reservations: [{ id: 'r1', at: 1, attempt: 'a1' }],
    settled: ['r0'],
    failedAttempts: ['a0'],
    completionId: 'c1',
    xid: 'x1',
    plan: PLAN,
    sessionId: 's-1',
    effects: 'pending',
}

const BROKEN: [string, unknown][] = [
    ['an array', []],
    ['another version', { ...TICKET, v: 2 }],
    ['an unknown state', { ...TICKET, state: 'closed' }],
    ['no user token at start', { ...TICKET, userTokenAtStart: undefined }],
    ['a numeric binding', { ...TICKET, binding: 5 }],
    ['an empty binding', { ...TICKET, binding: '' }],
    ['an origin that inherits', { ...TICKET, origin: { inherit: true } }],
    ['an OAuth origin without its provider', { ...TICKET, origin: { method: 'oauth' } }],
    ['an unknown first factor', { ...TICKET, firstFactor: 'otp' }],
    ['a numeric redirect', { ...TICKET, redirect: 5 }],
    ['an OAuth link of another shape', { ...TICKET, pendingOAuthLink: { proof: 'guess' } }],
    ['failures as text', { ...TICKET, failures: '1' }],
    // feat-320: a count of failures is a whole number from zero; the lists a script keeps are there.
    ['negative failures', { ...TICKET, failures: -1 }],
    ['fractional failures', { ...TICKET, failures: 0.5 }],
    ['no reservations', { ...TICKET, reservations: undefined }],
    ['no settled list', { ...TICKET, settled: undefined }],
    ['a reservation without its time', { ...TICKET, reservations: [{ id: 'r1' }] }],
    ['a numeric settled id', { ...TICKET, settled: [1] }],
    ['unknown effects', { ...TICKET, effects: 'maybe' }],
    ['a plan without its device', { ...TICKET, plan: { ...PLAN, device: undefined } }],
    ['a plan with another auth state', { ...TICKET, plan: { ...PLAN, auth: { v: 1 } } }],
    ['a plan with a creation time as text', { ...TICKET, plan: { ...PLAN, createdAtMs: 'now' } }],
]

beforeEach(() => {
    vi.clearAllMocks()
})

describe('mfaTicketStore.read', () => {
    it('hands a valid ticket over as it is', async () => {
        redis.get.mockResolvedValue(JSON.stringify(TICKET))
        await expect(mfaTicketStore.read(newTicketId())).resolves.toEqual(TICKET)
        expect(logger.warn).not.toHaveBeenCalled()
    })

    // Lua's cjson writes an empty array back as an empty object; the reader takes both.
    it('reads the empty lists a Lua script wrote back as objects', async () => {
        redis.get.mockResolvedValue(
            JSON.stringify({ ...TICKET, reservations: {}, settled: {}, failedAttempts: {} }),
        )
        await expect(mfaTicketStore.read(newTicketId())).resolves.toEqual({
            ...TICKET,
            reservations: [],
            settled: [],
            failedAttempts: [],
        })
    })

    it('reads a ticket that is not JSON as gone, without the record in the log', async () => {
        redis.get.mockResolvedValue('{"binding":"browser-a",')
        await expect(mfaTicketStore.read(newTicketId())).resolves.toBeNull()
        expect(logger.warn).toHaveBeenCalledTimes(1)
        expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('browser-a')
    })

    it.each(BROKEN)('reads a ticket with %s as gone', async (_, record) => {
        redis.get.mockResolvedValue(JSON.stringify(record))
        await expect(mfaTicketStore.read(newTicketId())).resolves.toBeNull()
        expect(logger.warn).toHaveBeenCalledTimes(1)
        expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('token-at-start-1')
    })
})

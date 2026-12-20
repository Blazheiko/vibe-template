import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'

import type { SessionInfo } from '#vendor/types/types.js'

// A refused record is logged as a warning; keep the runs quiet.
vi.mock('#vendor/utils/logger.js', () => ({
    default: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

const { decodeSessionRecord, decodeSessionRecordAt } = await import('./session-record.js')
const { ANON_SESSION_NAMESPACE } = await import('./session-namespace.js')

// Property tests of the stored session record (docs/quality/invariants.md): what the session
// storage writes (JSON.stringify of a SessionInfo) reads back unchanged, and any other text is
// refused without an exception. A fixed seed keeps the runs deterministic.
const RUNS = { seed: 484, numRuns: 300 }

const KNOWN = [
    'userId',
    'userToken',
    'wsToken',
    'csrfToken',
    'completionId',
    'pending',
    'device',
    'auth',
]

const isoArb = fc
    .integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2100, 0, 1) })
    .map((at) => new Date(at).toISOString())
const textArb = fc.string({ unit: 'binary', maxLength: 40 })
const record = <T extends Record<string, unknown>>(
    model: { [K in keyof T]: fc.Arbitrary<T[K]> },
    requiredKeys: (keyof T)[],
) => fc.record(model, { requiredKeys, noNullPrototype: true })

const deviceArb = record(
    {
        publicId: textArb,
        ip: textArb,
        userAgent: textArb,
        method: fc.constantFrom('password', 'oauth', 'register', 'passkey'),
        provider: textArb,
        signedInAt: isoArb,
    },
    ['publicId', 'ip', 'userAgent', 'method', 'signedInAt'],
)

const authArb = record(
    {
        v: fc.constant(1 as const),
        amr: fc.uniqueArray(fc.constantFrom('pwd', 'oauth', 'otp', 'webauthn', 'recovery'), {
            maxLength: 3,
        }),
        aal: fc.constantFrom(1 as const, 2 as const),
        authenticatedAt: isoArb,
        verified: fc.dictionary(fc.constantFrom('pwd', 'oauth', 'otp', 'webauthn'), isoArb, {
            noNullPrototype: true,
        }),
    },
    ['v', 'amr', 'aal', 'authenticatedAt', 'verified'],
)

// Free-form fields of the data (OAuth state and the like): any other key, any JSON value.
const extraArb = fc.dictionary(
    textArb.filter((key) => !KNOWN.includes(key)),
    fc.jsonValue(),
    { maxKeys: 3, noNullPrototype: true },
)

const dataArb = fc
    .tuple(
        record(
            {
                userId: fc.bigInt({ min: 1n, max: 2n ** 63n - 1n }).map(String),
                userToken: fc.stringMatching(/^[0-9a-f]{32}$/),
                wsToken: textArb,
                csrfToken: textArb,
                completionId: textArb,
                pending: fc.boolean(),
                device: deviceArb,
                auth: authArb,
            },
            [],
        ),
        extraArb,
    )
    .map(([known, extra]) => ({ ...extra, ...known }))

const sessionArb: fc.Arbitrary<SessionInfo> = record(
    { id: textArb, data: dataArb, createdAt: isoArb, updatedAt: isoArb },
    ['id', 'data', 'createdAt'],
)

/** The JSON a stored value becomes: what JSON.stringify keeps (a -0 is written as 0). */
const asStored = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

describe('session record (properties)', () => {
    it('a stored session reads back as it was written', () => {
        fc.assert(
            fc.property(sessionArb, (session) => {
                const raw = JSON.stringify(session)
                expect(decodeSessionRecord(raw)).toEqual(asStored(session))
                const key = {
                    sessionId: session.id,
                    userToken: session.data.userToken ?? ANON_SESSION_NAMESPACE,
                }
                expect(decodeSessionRecordAt(raw, key)).toEqual(asStored(session))
            }),
            RUNS,
        )
    })

    it('a record stored under the key of another session or token reads as gone', () => {
        fc.assert(
            fc.property(sessionArb, textArb, (session, other) => {
                const owner = session.data.userToken ?? ANON_SESSION_NAMESPACE
                fc.pre(other !== session.id && other !== owner)
                const raw = JSON.stringify(session)
                expect(
                    decodeSessionRecordAt(raw, { sessionId: other, userToken: owner }),
                ).toBeNull()
                expect(
                    decodeSessionRecordAt(raw, { sessionId: session.id, userToken: other }),
                ).toBeNull()
            }),
            RUNS,
        )
    })

    it('any text reads as a session or as gone, never throws', () => {
        const rawArb = fc.oneof(
            fc.string({ unit: 'binary' }),
            fc.jsonValue().map((value) => JSON.stringify(value)),
            // A valid record with one field replaced by any JSON value.
            fc
                .tuple(
                    sessionArb,
                    fc.constantFrom('id', 'data', 'createdAt', 'updatedAt'),
                    fc.jsonValue(),
                )
                .map(([session, field, value]) => JSON.stringify({ ...session, [field]: value })),
        )
        fc.assert(
            fc.property(rawArb, (raw) => {
                const session = decodeSessionRecord(raw)
                // A record read is a session in shape; anything else is null.
                const shape =
                    session === null
                        ? null
                        : [typeof session.id, typeof session.createdAt, typeof session.data]
                expect(shape === null || shape.join() === 'string,string,object').toBe(true)
            }),
            RUNS,
        )
    })
})

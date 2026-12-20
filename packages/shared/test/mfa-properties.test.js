import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'

import {
    AUTH_METHOD_REFS,
    MARK_CLOCK_SKEW_MS,
    isActiveRecovery,
    isFresh,
    isSessionAuthState,
    latestMark,
    mergeSessionAuth,
} from '../dist/mfa/index.js'

// Property tests of the session auth state (docs/quality/invariants.md): the freshness window,
// the recovery window and the JSON round trip of a stored state. The expected answers come from
// models written here over plain millisecond numbers. A fixed seed keeps the runs deterministic.
const RUNS = { seed: 484, numRuns: 300 }

const VERIFIED_METHODS = AUTH_METHOD_REFS.filter((method) => method !== 'recovery')
const MIN_MS = Date.UTC(2000, 0, 1)
const MAX_MS = Date.UTC(2100, 0, 1)

const instantArb = fc.integer({ min: MIN_MS, max: MAX_MS })
const isoArb = instantArb.map((at) => new Date(at).toISOString())

const verifiedArb = fc.dictionary(fc.constantFrom(...VERIFIED_METHODS), isoArb, {
    maxKeys: 4,
    noNullPrototype: true,
})

const recoveryArb = fc.record(
    {
        startedAt: isoArb,
        expiresAt: isoArb,
        replacementFactor: fc.record(
            {
                kind: fc.constantFrom('totp', 'webauthn'),
                id: fc.string({ minLength: 1, maxLength: 24 }),
                at: isoArb,
            },
            { noNullPrototype: true },
        ),
    },
    { requiredKeys: ['startedAt', 'expiresAt'], noNullPrototype: true },
)

const authArb = fc.record(
    {
        v: fc.constant(1),
        amr: fc.uniqueArray(fc.constantFrom(...AUTH_METHOD_REFS), { maxLength: 3 }),
        aal: fc.constantFrom(1, 2),
        authenticatedAt: isoArb,
        verified: verifiedArb,
        recovery: recoveryArb,
    },
    { requiredKeys: ['v', 'amr', 'aal', 'authenticatedAt', 'verified'], noNullPrototype: true },
)

const authWith = (verified) => ({
    v: 1,
    amr: ['pwd'],
    aal: 1,
    authenticatedAt: new Date(MIN_MS).toISOString(),
    verified,
})

test('a stored auth state reads back from JSON as it was written', () => {
    fc.assert(
        fc.property(authArb, (auth) => {
            const read = JSON.parse(JSON.stringify(auth))
            assert.equal(isSessionAuthState(read), true)
            assert.deepEqual(read, auth)
        }),
        RUNS,
    )
})

test('isSessionAuthState answers a boolean for any JSON value, never throws', () => {
    fc.assert(
        fc.property(fc.jsonValue(), (value) => {
            assert.equal(typeof isSessionAuthState(value), 'boolean')
        }),
        RUNS,
    )
})

test('a mark is fresh exactly within the window before now, and up to the skew after it', () => {
    fc.assert(
        fc.property(
            fc.constantFrom(...VERIFIED_METHODS),
            instantArb,
            fc.integer({ min: -(3 * 24 * 3600_000), max: 3 * 24 * 3600_000 }),
            fc.integer({ min: 0, max: 24 * 3600 }),
            (method, now, offset, windowSeconds) => {
                const at = now - offset
                const auth = authWith({ [method]: new Date(at).toISOString() })
                // offset > 0: the mark is in the past; < 0: in the future (clock skew).
                const expected =
                    offset >= 0 ? offset <= windowSeconds * 1000 : -offset <= MARK_CLOCK_SKEW_MS
                assert.equal(isFresh(auth, method, now, windowSeconds), expected)
            },
        ),
        RUNS,
    )
})

test('the window is inclusive at its edge and closed one millisecond after it', () => {
    fc.assert(
        fc.property(instantArb, fc.integer({ min: 0, max: 24 * 3600 }), (now, windowSeconds) => {
            const edge = authWith({ otp: new Date(now - windowSeconds * 1000).toISOString() })
            const past = authWith({ otp: new Date(now - windowSeconds * 1000 - 1).toISOString() })
            assert.equal(isFresh(edge, 'otp', now, windowSeconds), true)
            assert.equal(isFresh(past, 'otp', now, windowSeconds), false)
        }),
        RUNS,
    )
})

test('latestMark is the latest mark of the methods asked, a mark beyond the skew left out', () => {
    fc.assert(
        fc.property(verifiedArb, instantArb, (verified, now) => {
            const auth = authWith(verified)
            const counted = VERIFIED_METHODS.map((method) => verified[method])
                .filter((iso) => iso !== undefined)
                .map((iso) => Date.parse(iso))
                .filter((at) => at <= now + MARK_CLOCK_SKEW_MS)
            const expected = counted.length === 0 ? null : Math.max(...counted)
            assert.equal(latestMark(auth, VERIFIED_METHODS, now), expected)
        }),
        RUNS,
    )
})

test('a recovery session is active strictly before its expiry', () => {
    fc.assert(
        fc.property(authArb, instantArb, (auth, now) => {
            const expected =
                auth.recovery !== undefined && now < Date.parse(auth.recovery.expiresAt)
            assert.equal(isActiveRecovery(auth, now), expected)
        }),
        RUNS,
    )
})

test('a merge keeps the later of both marks of each method and the level of the current state', () => {
    fc.assert(
        fc.property(authArb, authArb, (current, next) => {
            const merged = mergeSessionAuth(current, next)
            for (const method of VERIFIED_METHODS) {
                const marks = [current.verified[method], next.verified[method]].filter(
                    (iso) => iso !== undefined,
                )
                const latest =
                    marks.length === 0
                        ? undefined
                        : Math.max(...marks.map((iso) => Date.parse(iso)))
                const got = merged.verified[method]
                assert.equal(got === undefined ? undefined : Date.parse(got), latest, method)
            }
            assert.deepEqual([merged.amr, merged.aal], [current.amr, current.aal])
            // A recovery removed in the current state is never brought back.
            if (current.recovery === undefined) assert.equal(merged.recovery, undefined)
            assert.equal(isSessionAuthState(JSON.parse(JSON.stringify(merged))), true)
        }),
        RUNS,
    )
})

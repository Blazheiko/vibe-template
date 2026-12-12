import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    CURRENT_SESSION_REASON,
    CsrfRejectReason,
    ErrorReason,
    ErrorReasonValues,
    LOGOUT_RETRY_REASON,
    isErrorReason,
} from '../dist/errors/index.js'
import { MFA_REASONS } from '../dist/mfa/index.js'

// The error reason catalog: one spelling per code, all snake_case, and the older names
// (CsrfRejectReason, the session constants, MFA_REASONS) are views of it, not copies.

test('every reason is a unique snake_case code', () => {
    assert.ok(ErrorReasonValues.length > 0)
    assert.equal(new Set(ErrorReasonValues).size, ErrorReasonValues.length)
    for (const value of ErrorReasonValues)
        assert.match(value, /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/, value)
})

test('the values are the leaves of the grouped catalog', () => {
    const leaves = Object.values(ErrorReason).flatMap((group) => Object.values(group))
    assert.deepEqual([...ErrorReasonValues], leaves)
})

test('isErrorReason accepts catalog values only', () => {
    assert.equal(isErrorReason('invalid_cursor'), true)
    assert.equal(isErrorReason('token_mismatch'), true)
    for (const bad of [
        '',
        'Invalid_cursor',
        'no_email',
        'already_verified',
        1,
        null,
        undefined,
        {},
    ]) {
        assert.equal(isErrorReason(bad), false, JSON.stringify(bad))
    }
})

test('csrf, session and MFA reasons are groups of the catalog', () => {
    assert.equal(CsrfRejectReason, ErrorReason.csrf)
    assert.equal(MFA_REASONS, ErrorReason.mfa)
    assert.equal(CURRENT_SESSION_REASON, 'current_session')
    assert.equal(LOGOUT_RETRY_REASON, 'logout_retry')
})

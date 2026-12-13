// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ErrorCodeValues, ErrorReasonValues } from 'shared/errors'

import en from '@/locales/en'
import pl from '@/locales/pl'
import uk from '@/locales/uk'
import { errorText, errorTextKey } from './error-text'

// feat-446: every reason of the catalog has its own text in every shipped locale, every
// ErrorCode a fallback text, and an answer this build does not know falls back without throwing.

const LOCALES = { en, uk, pl } as const

const lookup = (tree: unknown, key: string): unknown =>
    key
        .split('.')
        .reduce<unknown>(
            (node, part) =>
                typeof node === 'object' && node !== null
                    ? (node as Record<string, unknown>)[part]
                    : undefined,
            tree,
        )

describe('error texts', () => {
    it.each(Object.keys(LOCALES) as (keyof typeof LOCALES)[])(
        '%s has a text for every ErrorReason and every ErrorCode',
        (code) => {
            const missing = [
                ...ErrorReasonValues.map((reason) => `errors.reason.${reason}`),
                ...ErrorCodeValues.map((errorCode) => `errors.code.${errorCode}`),
                'errors.generic',
            ].filter((key) => {
                const text = lookup(LOCALES[code], key)
                return typeof text !== 'string' || text.trim() === ''
            })
            expect(missing).toEqual([])
        },
    )

    it('has no reason text the catalog does not know', () => {
        expect(Object.keys(en.errors.reason).sort()).toEqual([...ErrorReasonValues].sort())
    })
})

describe('errorTextKey', () => {
    it('picks the text of a known reason', () => {
        expect(
            errorTextKey({ status: 'error', code: 'csrf_invalid', reason: 'origin_mismatch' }),
        ).toBe('errors.reason.origin_mismatch')
        // A WS transport envelope has no status.
        expect(errorTextKey({ code: 'unauthorized', reason: 'session_expired' })).toBe(
            'errors.reason.session_expired',
        )
    })

    it('falls back to the ErrorCode text for a reason this build does not know', () => {
        expect(
            errorTextKey({
                status: 'error',
                code: 'conflict',
                reason: 'reason_from_a_newer_backend',
            }),
        ).toBe('errors.code.conflict')
    })

    it('falls back to the transport code, then to the generic text', () => {
        expect(errorTextKey({ status: 'error', code: 'brand_new_code' }, 'rate_limited')).toBe(
            'errors.code.rate_limited',
        )
        expect(errorTextKey({ status: 'error', code: 'brand_new_code' })).toBe('errors.generic')
        expect(errorTextKey(null)).toBe('errors.generic')
        expect(errorTextKey('oops')).toBe('errors.generic')
    })

    it('errorText translates the key in each locale', () => {
        const body = { status: 'error', code: 'csrf_invalid', reason: 'fetch_site_cross_site' }
        for (const locale of Object.values(LOCALES)) {
            const t = (key: string): string => String(lookup(locale, key))
            expect(errorText(t, body)).toBe(locale.errors.reason.fetch_site_cross_site)
        }
        expect(errorText((key) => key, { code: 'x', reason: 'y' })).toBe('errors.generic')
    })
})

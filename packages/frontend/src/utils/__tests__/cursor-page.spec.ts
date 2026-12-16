import { describe, expect, it } from 'vitest'

import { isInvalidCursor } from '../cursor-page'

const error = (reason?: string) => ({
    data: { status: 'error', code: 'bad_request', message: 'Invalid cursor', reason },
    error: { message: 'Invalid cursor', code: 'bad_request' as const, transportCode: 400 },
})

describe('isInvalidCursor', () => {
    it('tells the invalid_cursor answer of a list', () => {
        expect(isInvalidCursor(error('invalid_cursor'))).toBe(true)
    })

    it('is false for another error, a network failure and a page', () => {
        expect(isInvalidCursor(error('invalid_range'))).toBe(false)
        expect(isInvalidCursor(error())).toBe(false)
        expect(isInvalidCursor({ data: null, error: { message: 'x', transportCode: 0 } })).toBe(
            false,
        )
        expect(
            isInvalidCursor({
                data: { status: 'success', items: [], nextCursor: null },
                error: null,
            }),
        ).toBe(false)
    })
})

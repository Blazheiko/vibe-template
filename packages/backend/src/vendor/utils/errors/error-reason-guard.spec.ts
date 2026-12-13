import { afterEach, describe, expect, it, vi } from 'vitest'

import logger from '#vendor/utils/logger.js'
import {
    UnknownErrorReasonError,
    getErrorReasonMode,
    guardErrorReason,
    guardErrorReasonAtExit,
    isErrorBody,
    takeErrorReasonViolations,
    withErrorReasonMode,
} from './error-reason-guard.js'

const EXIT = { route: 'api/probe', transport: 'http' } as const
// Built at run time, as a reason passed in a variable or put together from parts would be.
const unknownReason = ['not', 'in', 'catalog'].join('_')

afterEach(() => {
    vi.restoreAllMocks()
})

describe('guardErrorReason', () => {
    it('runs in strict mode for the whole test suite (the setup file)', () => {
        expect(getErrorReasonMode()).toBe('strict')
    })

    it('returns a body without reason, or with a catalog reason, as the same object', () => {
        const plain = { status: 'error', code: 'bad_request', message: 'x' }
        const known = { ...plain, reason: 'invalid_cursor' }
        expect(guardErrorReason(plain, EXIT)).toBe(plain)
        expect(guardErrorReason(known, EXIT)).toBe(known)
    })

    it('leaves non-objects alone', () => {
        for (const value of [null, undefined, 'text', 1, [{ reason: unknownReason }]]) {
            expect(guardErrorReason(value, EXIT)).toBe(value)
        }
    })

    it('strict: throws and records the violation, naming the route and the code', () => {
        const body = { status: 'error', code: 'forbidden', message: 'x', reason: unknownReason }
        const message = 'Unknown error reason on http route api/probe with code forbidden'
        expect(() => guardErrorReason(body, EXIT)).toThrow(UnknownErrorReasonError)
        expect(() => guardErrorReason(body, EXIT)).toThrow(message)
        expect(takeErrorReasonViolations()).toEqual([message, message])
        expect(takeErrorReasonViolations()).toEqual([])
    })

    it('normal: drops the reason, keeps code and message, logs one error with route and code', async () => {
        const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined)
        const body = { status: 'error', code: 'forbidden', message: 'x', reason: unknownReason }

        const sent = await withErrorReasonMode('normal', () => guardErrorReason(body, EXIT))

        expect(sent).toEqual({ status: 'error', code: 'forbidden', message: 'x' })
        expect(body.reason).toBe(unknownReason)
        expect(error).toHaveBeenCalledTimes(1)
        expect(error).toHaveBeenCalledWith(
            {
                route: 'api/probe',
                transport: 'http',
                code: 'forbidden',
                reason: unknownReason,
            },
            'Error reason outside the catalog removed from the response',
        )
    })

    it('normal: a reason that is not a string is dropped too', async () => {
        vi.spyOn(logger, 'error').mockImplementation(() => undefined)
        const sent = await withErrorReasonMode('normal', () =>
            guardErrorReason({ code: 'bad_request', message: 'x', reason: 42 }, EXIT),
        )
        expect(sent).toEqual({ code: 'bad_request', message: 'x' })
    })

    it('withErrorReasonMode restores the mode after a throw', async () => {
        await expect(
            withErrorReasonMode('normal', () => {
                throw new Error('boom')
            }),
        ).rejects.toThrow('boom')
        expect(getErrorReasonMode()).toBe('strict')
    })
})

describe('guardErrorReasonAtExit', () => {
    it('passes a known body through without calling the replacement', () => {
        const replacement = vi.fn()
        const body = { code: 'bad_request', message: 'x', reason: 'invalid_cursor' }
        expect(guardErrorReasonAtExit(body, EXIT, replacement)).toBe(body)
        expect(replacement).not.toHaveBeenCalled()
    })

    it('strict: never throws; logs the exception and answers the replacement', () => {
        const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined)
        const body = { code: 'forbidden', message: 'x', reason: unknownReason }

        const sent = guardErrorReasonAtExit(body, EXIT, () => ({ code: 'internal_error' }))

        expect(sent).toEqual({ code: 'internal_error' })
        expect(error).toHaveBeenCalledTimes(1)
        const [fields, message] = error.mock.calls[0] as [{ err: Error }, string]
        expect(fields).toMatchObject({ route: 'api/probe', transport: 'http', code: 'forbidden' })
        expect(fields.err).toBeInstanceOf(UnknownErrorReasonError)
        expect(message).toBe('Error reason outside the catalog (strict mode)')
        expect(takeErrorReasonViolations()).toHaveLength(1)
    })

    it('normal: drops the reason like guardErrorReason', async () => {
        vi.spyOn(logger, 'error').mockImplementation(() => undefined)
        const replacement = vi.fn()
        const sent = await withErrorReasonMode('normal', () =>
            guardErrorReasonAtExit({ code: 'forbidden', reason: unknownReason }, EXIT, replacement),
        )
        expect(sent).toEqual({ code: 'forbidden' })
        expect(replacement).not.toHaveBeenCalled()
    })
})

describe('isErrorBody', () => {
    it('is an object with status error', () => {
        expect(isErrorBody({ status: 'error' })).toBe(true)
        expect(isErrorBody({ status: 'success' })).toBe(false)
        expect(isErrorBody('error')).toBe(false)
        expect(isErrorBody(null)).toBe(false)
    })
})

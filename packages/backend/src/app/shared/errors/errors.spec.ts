import { describe, expect, it } from 'vitest'
import {
    appErrorMessage,
    appErrorReason,
    badRequest,
    conflict,
    forbidden,
    internal,
    internalMessage,
    notFound,
    unauthorized,
} from './errors.js'

describe('shared errors', () => {
    it('builds domain errors', () => {
        expect(badRequest('Bad input', 'invalid_token')).toEqual({
            _tag: 'BadRequest',
            message: 'Bad input',
            reason: 'invalid_token',
        })
        expect(unauthorized()).toEqual({
            _tag: 'Unauthorized',
            message: 'Unauthorized',
        })
        expect(forbidden('Denied', 'recovery_session')).toEqual({
            _tag: 'Forbidden',
            message: 'Denied',
            reason: 'recovery_session',
        })
        expect(notFound('User', 'User not found')).toEqual({
            _tag: 'NotFound',
            resource: 'User',
            message: 'User not found',
        })
        expect(conflict('Conflict', 'passkey_exists')).toEqual({
            _tag: 'Conflict',
            message: 'Conflict',
            reason: 'passkey_exists',
        })
        expect(internal(new Error('boom'), 'Hidden')).toEqual({
            _tag: 'Internal',
            publicMessage: 'Hidden',
            cause: new Error('boom'),
        })
        expect(internalMessage('Hidden')).toEqual({
            _tag: 'Internal',
            publicMessage: 'Hidden',
        })
    })

    it('extracts public message and reason', () => {
        expect(appErrorMessage(badRequest('Bad input', 'invalid_token'))).toBe('Bad input')
        expect(appErrorMessage(internal(new Error('boom'), 'Hidden'))).toBe('Hidden')
        expect(appErrorReason(conflict('Conflict', 'passkey_exists'))).toBe('passkey_exists')
        expect(appErrorReason(notFound('User', 'Missing'))).toBeUndefined()
    })
})

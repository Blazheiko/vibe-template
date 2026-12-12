import { describe, expect, it } from 'vitest'
import { appErrorToPayload } from './app-error-payload.js'
import { badRequest, conflict, forbidden, internal, notFound, unauthorized } from './errors.js'

const APP_ERROR_CASES = [
    { error: badRequest('Bad', 'invalid_token'), status: 400 },
    { error: unauthorized(), status: 401 },
    { error: forbidden('Denied', 'recovery_session'), status: 403 },
    { error: notFound('User', 'Missing'), status: 404 },
    { error: conflict('Already', 'passkey_exists'), status: 409 },
    { error: internal(new Error('boom'), 'Hidden'), status: 500 },
] as const

type AppErrorCase = (typeof APP_ERROR_CASES)[number]

describe('app-error-payload', () => {
    it.each(APP_ERROR_CASES)(
        'serializes %s for HTTP and websocket clients',
        ({ error }: AppErrorCase) => {
            const wsPayload = appErrorToPayload(error)

            expect(wsPayload).toEqual({
                status: 'error',
                message: error._tag === 'Internal' ? error.publicMessage : error.message,
                code:
                    error._tag === 'BadRequest'
                        ? 'bad_request'
                        : error._tag === 'Unauthorized'
                          ? 'unauthorized'
                          : error._tag === 'Forbidden'
                            ? 'forbidden'
                            : error._tag === 'NotFound'
                              ? 'not_found'
                              : error._tag === 'Conflict'
                                ? 'conflict'
                                : 'internal_error',
                ...('reason' in error ? { reason: error.reason } : {}),
            })

            if ('reason' in error) {
                expect(wsPayload.reason).toBe(error.reason)
            } else {
                expect(wsPayload.reason).toBeUndefined()
            }
        },
    )
})

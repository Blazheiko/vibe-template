import type { ErrorReason } from 'shared/errors'
import type { ErrorResponse, WsResponseData } from '#vendor/types/types.js'
import { guardErrorReasonAtExit } from '#vendor/utils/errors/error-reason-guard.js'

// One shape for every WS transport error: status 'error', data null and the
// envelope in `error`. Business errors of controllers and middleware travel in `data`
// instead, as the route ResponseSchema describes them.

// `reason` is checked against the catalog here (guardErrorReason): every WS transport error
// is built by this function.
export const createWsErrorEnvelope = (
    code: string,
    message: string,
    options?: { reason?: ErrorReason; details?: unknown; route?: string },
): ErrorResponse =>
    guardErrorReasonAtExit<ErrorResponse, ErrorResponse>(
        {
            code,
            message,
            ...(options?.reason !== undefined ? { reason: options.reason } : {}),
            ...(options?.details !== undefined ? { details: options.details } : {}),
        },
        { route: options?.route, transport: 'ws' },
        () => ({ code: 'internal_error', message: 'Internal server error' }),
    )

/** Turns a response into a transport error; drops whatever `data` the handler wrote. */
export const setWsError = (responseData: WsResponseData, envelope: ErrorResponse): void => {
    responseData.status = 'error'
    responseData.data = null
    responseData.error = envelope
}

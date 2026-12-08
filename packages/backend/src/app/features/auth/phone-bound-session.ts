import type { HttpContext } from '#vendor/types/types.js'

/**
 * The id of the session a phone-bound flow (registration, phone reset, phone link) passes to its
 * service, or null, logged as a warning, when the request has no session.
 */
export function getSessionIdForPhoneBoundFlow(
    context: Pick<HttpContext, 'logger' | 'session' | 'httpData'>,
    operation:
        | 'startPhoneRegistration'
        | 'completePhoneRegistration'
        | 'startPhonePasswordReset'
        | 'startPhoneLink'
        | 'confirmPhoneLink',
): string | null {
    const sessionId = context.session.sessionInfo?.id ?? null

    if (sessionId === null) {
        context.logger.warn(
            {
                operation,
                ipAddress: context.httpData.ip ?? null,
            },
            'Expected session for phone-bound auth flow, but no session was allocated',
        )
    }

    return sessionId
}

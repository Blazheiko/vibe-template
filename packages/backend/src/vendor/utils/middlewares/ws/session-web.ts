import { nowUnixMs } from 'shared/brand'
import type { HttpContext, Middleware } from '#vendor/types/types.js'
import { sessionHandler } from '#vendor/utils/session/session-handler.js'
import sessionConfig from '#config/session.js'
import { isActiveRecovery, MFA_REASONS } from 'shared/mfa'
import { getSessionCsrfToken } from '#vendor/utils/session/csrf-token.js'
import { describeMiddleware } from '#vendor/routing/middleware-doc.js'

/**
 * The CSRF token is not embedded in the cacheable HTML shell, so a guard that
 * short-circuits the chain has to hand it over itself. Without this an anonymous
 * visitor would be stuck: `main/init` is rejected by `auth_guard` with a 401, and
 * the login request it needs to sign is itself behind `csrf_guard`.
 *
 * This only touches payloads written by the middleware chain (401 from
 * `auth_guard`, 403 from `csrf_guard`, rate-limit rejections). Route handlers run
 * after the chain unwinds, so their responses are untouched and keep returning
 * the token explicitly where the contract promises it.
 */
const attachCsrfToken = (context: HttpContext): void => {
    // The browser does not get this session's cookie, so its token would sign nothing.
    if (context.session.isCookieWithheld?.() === true) return
    const token = getSessionCsrfToken(context.session.sessionInfo)
    if (token === undefined) return

    const payload = context.responseData.payload
    if (
        payload === null ||
        typeof payload !== 'object' ||
        Array.isArray(payload) ||
        Buffer.isBuffer(payload)
    ) {
        return
    }

    // A payload that already carries a token (a rotation) wins.
    payload['csrfToken'] ??= token
}

/**
 * False (and a 403 written) when a recovery session reaches a route that does not
 * allow it. Exported for the registry test, which runs it for every route.
 */
export const recoveryGate = (context: HttpContext): boolean => {
    const auth = context.session.sessionInfo?.data.auth
    if (auth?.recovery === undefined || !isActiveRecovery(auth, nowUnixMs())) return true
    if (context.httpData.allowInRecovery === true) return true
    context.responseData.status = 403
    context.responseData.payload = {
        status: 'error',
        code: 'forbidden',
        message: 'Finish recovering your account first',
        reason: MFA_REASONS.recoverySession,
    }
    return false
}

const sessionWeb: Middleware = async (
    context: HttpContext,
    next: () => Promise<void>,
): Promise<void> => {
    await sessionHandler(context, context.httpData.cookies.get(sessionConfig.cookieName), undefined)
    // A recovery session is its own mode: only the routes that rebuild the
    // factors let it in, whatever the route (sign-in, reset, OAuth) does without a session guard.
    if (!recoveryGate(context)) {
        attachCsrfToken(context)
        return
    }

    // From here on the request's log records name the user.
    const userId = context.auth.getUserId()
    if (userId !== null) {
        context.logger = context.logger.child({ userId })
    }

    await next()

    attachCsrfToken(context)
}

// For the routes doc: the cookie is optional (an anonymous session is made), so no security
// scheme; a recovery session is refused outside the routes that allow it, and a session store
// that does not answer is a 503 (RedisUnavailableError).
export default describeMiddleware(sessionWeb, {
    responses: [
        {
            status: 403,
            description: 'Recovery session not allowed here',
            unlessRoute: 'allowInRecovery',
        },
        { status: 503, description: 'Session store unavailable' },
    ],
})

import logger from '#vendor/utils/logger.js'
import { isValidEntityId } from 'shared/brand'
import { isSessionAuthState } from 'shared/mfa'
import { ANON_SESSION_NAMESPACE } from '#vendor/utils/session/session-namespace.js'
import type {
    SessionData,
    SessionDevice,
    SessionInfo,
    SessionSignInMethod,
} from '#vendor/types/types.js'

// feat-315: a session record read back from Redis is checked before it is used, by the HTTP
// session storage and the WebSocket upgrade alike. A record that does not parse or has another
// shape is a gone session (fail-closed): the reader answers as for a missing key, and the
// sign-in starts again. The record is never logged: it holds the session tokens.

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

const isOptionalString = (value: unknown): boolean =>
    value === undefined || typeof value === 'string'

const SIGN_IN_METHODS: readonly SessionSignInMethod[] = ['password', 'oauth', 'register', 'passkey']

/** The device of a session (and of the plan of an MFA ticket). */
export const isSessionDevice = (value: unknown): value is SessionDevice =>
    isPlainObject(value) &&
    typeof value['publicId'] === 'string' &&
    typeof value['ip'] === 'string' &&
    typeof value['userAgent'] === 'string' &&
    (SIGN_IN_METHODS as readonly unknown[]).includes(value['method']) &&
    isOptionalString(value['provider']) &&
    typeof value['signedInAt'] === 'string'

/** The known fields of the data; any other key is free-form (`SessionData` is open). */
const isSessionData = (value: unknown): value is SessionData =>
    isPlainObject(value) &&
    (value['userId'] === undefined ||
        (typeof value['userId'] === 'string' && isValidEntityId(value['userId']))) &&
    isOptionalString(value['userToken']) &&
    isOptionalString(value['wsToken']) &&
    isOptionalString(value['csrfToken']) &&
    isOptionalString(value['completionId']) &&
    (value['pending'] === undefined || typeof value['pending'] === 'boolean') &&
    (value['device'] === undefined || isSessionDevice(value['device'])) &&
    (value['auth'] === undefined || isSessionAuthState(value['auth']))

const isSessionInfo = (value: unknown): value is SessionInfo =>
    isPlainObject(value) &&
    typeof value['id'] === 'string' &&
    typeof value['createdAt'] === 'string' &&
    isOptionalString(value['updatedAt']) &&
    isSessionData(value['data'])

/**
 * The session a stored record holds, or null when it does not parse or has another shape. The
 * one place a session record becomes a `SessionInfo`.
 */
export const decodeSessionRecord = (raw: string): SessionInfo | null => {
    let value: unknown
    try {
        value = JSON.parse(raw)
    } catch {
        // The parser's message quotes the input; it stays out of the log.
        logger.warn('Session record is not JSON; treated as gone')
        return null
    }
    if (!isSessionInfo(value)) {
        logger.warn('Session record has an unexpected shape; treated as gone')
        return null
    }
    return value
}

/** Where a session record is stored: `session:<userToken>:<sessionId>`. */
export interface SessionRecordKey {
    readonly sessionId: string
    readonly userToken: string
}

/**
 * feat-320: the session the record stored under `key` holds, or null. Every writer keys a record by
 * its own id and token (the anonymous namespace for one without a token), so a record of another
 * session or token under this key is refused like one of another shape: it would hand the request
 * that session's state (its CSRF token, its MFA level).
 */
export const decodeSessionRecordAt = (raw: string, key: SessionRecordKey): SessionInfo | null => {
    const session = decodeSessionRecord(raw)
    if (session === null) return null
    const owner = session.data.userToken ?? ANON_SESSION_NAMESPACE
    if (session.id !== key.sessionId || owner !== key.userToken) {
        logger.warn('Session record does not belong to its key; treated as gone')
        return null
    }
    return session
}

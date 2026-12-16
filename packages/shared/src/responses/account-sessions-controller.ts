import { type } from '@arktype/type'
import { UA_DEVICE_TYPES } from '../utils/user-agent.js'
import { IsoDateTimeSchema, SessionPublicIdSchema } from '../brands/wire.js'
import { cursorPageSchema } from './cursor-page.js'
import { CanonicalErrorResponseSchema, type WithCanonicalError } from './error-response.js'

/**
 * How a session was signed in: a password (email or phone), an OAuth provider (its
 * name in `provider`), or the registration that created the account. A renewed session (password
 * change, "end all other sessions") keeps the method it was signed in with.
 */
export const SIGN_IN_METHODS = ['password', 'oauth', 'register', 'passkey'] as const
export type SignInMethod = (typeof SIGN_IN_METHODS)[number]

/**
 * One active session of the user. `browser` / `os` come from the User-Agent (`unknown` when
 * it cannot be told); `userAgent` and `ip` are shown as stored. `lastSeenAt` is accurate to an
 * hour; `online` means a WebSocket of this session is open on the instance that answered.
 */
export const SessionViewSchema = type({
    id: SessionPublicIdSchema,
    current: 'boolean',
    browser: 'string',
    os: 'string',
    deviceType: type.enumerated(...UA_DEVICE_TYPES),
    userAgent: 'string',
    ip: 'string',
    method: type.enumerated(...SIGN_IN_METHODS),
    provider: 'string | null',
    signedInAt: IsoDateTimeSchema,
    lastSeenAt: IsoDateTimeSchema.or('null'),
    online: 'boolean',
})
export type SessionView = typeof SessionViewSchema.infer

/**
 * A cursor page of the user's other sessions, newest first. `current` is set on the first page
 * only (no cursor) and is never among `items`. A page may be shorter than 50, even empty, and
 * still have a `nextCursor`: ask again with it.
 */
export const ListSessionsResponseSchema = cursorPageSchema(SessionViewSchema, {
    current: SessionViewSchema.or('null'),
})
export type ListSessionsResponse = WithCanonicalError<typeof ListSessionsResponseSchema.infer>

export const RevokeSessionResponseSchema = type.or(
    { status: "'success'" },
    CanonicalErrorResponseSchema,
)
export type RevokeSessionResponse = WithCanonicalError<typeof RevokeSessionResponseSchema.infer>

/**
 * "End all other sessions". The other sessions are ended in both success branches;
 * `sessionRenewed: false` means this session could not be renewed afterwards and the client signs
 * in again, as after a password change.
 */
export const RevokeOtherSessionsResponseSchema = type.or(
    {
        status: "'success'",
        sessionRenewed: 'true',
        csrfToken: 'string',
        wsUrl: 'string',
        wsToken: 'string',
    },
    { status: "'success'", sessionRenewed: 'false' },
    CanonicalErrorResponseSchema,
)
export type RevokeOtherSessionsResponse = WithCanonicalError<
    typeof RevokeOtherSessionsResponseSchema.infer
>

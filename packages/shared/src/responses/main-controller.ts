import { type } from '@arktype/type'
import { IsoDateTimeSchema } from '../brands/wire.js'
import { UserBaseSchema } from './user.js'
import { CanonicalErrorResponseSchema, type WithCanonicalError } from './error-response.js'
import { ProfilePreferencesSchema, ProfileRevisionSchema } from './account-controller.js'

export const PingResponseSchema = type({
    status: "'ok'",
})
export type PingResponse = typeof PingResponseSchema.infer

// GET /ready: 200 with "ok", 503 with "unavailable"; never names the failed dependency.
export const ReadyResponseSchema = type({
    status: "'ok' | 'unavailable'",
})
export type ReadyResponse = typeof ReadyResponseSchema.infer

export const InitResponseSchema = type.or(
    {
        status: "'ok'",
        'csrfToken?': 'string',
        // The common user fields (the same shape as a sign-in answers), the email and the
        // profile preferences with their revision: the same values as GET /account/profile, so
        // the client applies them right after init.
        'user?': UserBaseSchema.and({
            email: 'string',
            preferences: ProfilePreferencesSchema,
            revision: ProfileRevisionSchema,
        }),
        'wsUrl?': 'string',
        /** Null in a recovery session, which opens no WebSocket. */
        'wsToken?': 'string | null',
        /** A recovery session: the client shows only the recovery wizard. */
        'recovery?': { expiresAt: IsoDateTimeSchema, replaced: 'boolean' },
        'storage?': {
            'cdnUrl?': 'string',
            's3Prefix?': 'string',
            's3StaticDataPrefix?': 'string',
            's3DynamicDataPrefix?': 'string',
        },
    },
    CanonicalErrorResponseSchema,
)
export type InitResponse = WithCanonicalError<typeof InitResponseSchema.infer>

export const UpdateWsTokenResponseSchema = type.or(
    {
        status: "'ok'",
        'wsUrl?': 'string',
        'wsToken?': 'string',
    },
    CanonicalErrorResponseSchema,
)
export type UpdateWsTokenResponse = WithCanonicalError<typeof UpdateWsTokenResponseSchema.infer>

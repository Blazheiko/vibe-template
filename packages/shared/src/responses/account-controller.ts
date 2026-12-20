import { type } from '@arktype/type'
import { SHIPPED_LOCALE_CODES } from '../enums/languages.js'
import { COLOR_THEMES, THEMES } from '../enums/preferences.js'
import { CanonicalErrorResponseSchema, type WithCanonicalError } from './error-response.js'
import { RoleSchema } from '../access/role-schema.js'

/**
 * A preference is the user's explicit choice or `null` (no choice: the client shows its
 * default). A user without a `user_preferences` row has every preference `null`.
 */
export const ProfilePreferencesSchema = type({
    locale: type.enumerated(...SHIPPED_LOCALE_CODES).or('null'),
    timeZone: 'string | null',
    theme: type.enumerated(...THEMES).or('null'),
    colorTheme: type.enumerated(...COLOR_THEMES).or('null'),
    fontSize: '(14 <= number.integer <= 20) | null',
})
export type ProfilePreferences = typeof ProfilePreferencesSchema.infer

/**
 * The profile revision: a decimal string like the ids, `"0"` while the user has no
 * `user_preferences` row. Clients compare it as a number (`BigInt`), never as a string.
 */
export const ProfileRevisionSchema = type(/^(?:0|[1-9]\d*)$/)

// #region profile-schema
export const ProfileSchema = type({
    name: 'string',
    preferences: ProfilePreferencesSchema,
    revision: ProfileRevisionSchema,
})
export type Profile = typeof ProfileSchema.infer
// #endregion profile-schema

export const GetProfileResponseSchema = type.or(
    { status: "'success'", profile: ProfileSchema },
    CanonicalErrorResponseSchema,
)
export type GetProfileResponse = WithCanonicalError<typeof GetProfileResponseSchema.infer>

/**
 * The role of the signed-in user, read again by a tab on reconnect and when it is
 * shown again (a role change signal may have been lost meanwhile).
 */
export const GetAccessResponseSchema = type.or(
    { status: "'success'", role: RoleSchema },
    CanonicalErrorResponseSchema,
)
export type GetAccessResponse = WithCanonicalError<typeof GetAccessResponseSchema.infer>

// #region update-profile-response
export const UpdateProfileResponseSchema = type.or(
    { status: "'success'", profile: ProfileSchema },
    CanonicalErrorResponseSchema,
)
export type UpdateProfileResponse = WithCanonicalError<typeof UpdateProfileResponseSchema.infer>
// #endregion update-profile-response

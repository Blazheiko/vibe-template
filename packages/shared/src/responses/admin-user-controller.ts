import { type } from '@arktype/type'
import { EntityIdSchema } from '../brands/ids.js'
import { IsoDateTimeSchema } from '../brands/wire.js'
import { cursorPageSchema } from './cursor-page.js'
import { CanonicalErrorResponseSchema, type WithCanonicalError } from './error-response.js'
import { RoleSchema } from '../access/role-schema.js'

export const AdminUserListItemSchema = type({
    id: EntityIdSchema,
    name: 'string',
    email: 'string',
    registeredAt: IsoDateTimeSchema,
    // The role, and whether the email is verified (a staff role needs it).
    role: RoleSchema,
    emailVerified: 'boolean',
})
export type AdminUserListItem = typeof AdminUserListItemSchema.infer

/** A cursor page of users, newest first; `total` counts every match of the filters. */
export const AdminUserListResponseSchema = cursorPageSchema(AdminUserListItemSchema, {
    total: 'number',
})
export type AdminUserListResponse = WithCanonicalError<typeof AdminUserListResponseSchema.infer>

/** PATCH /admin/users/:id/role: the role the user has now; `changed` false for a no-op. */
export const SetUserRoleResponseSchema = type.or(
    {
        status: "'success'",
        user: { id: EntityIdSchema, role: RoleSchema },
        changed: 'boolean',
    },
    CanonicalErrorResponseSchema,
)
export type SetUserRoleResponse = WithCanonicalError<typeof SetUserRoleResponseSchema.infer>

/** The factors an administrator's reset removed. */
export const ResetUserMfaResponseSchema = type.or(
    {
        status: "'success'",
        user: { id: EntityIdSchema },
        removed: { totp: 'boolean', passkeys: 'number', recoveryCodes: 'number' },
    },
    CanonicalErrorResponseSchema,
)
export type ResetUserMfaResponse = WithCanonicalError<typeof ResetUserMfaResponseSchema.infer>

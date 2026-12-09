import { type } from '@arktype/type'
import { EntityIdSchema } from '../brands/ids.js'
import { IsoDateTimeSchema } from '../brands/wire.js'
import { RoleSchema } from '../access/role-schema.js'

/**
 * The fields of the signed-in account that every answer carrying it has, in one wire shape: a
 * sign-in, a registration or a contact change (`AuthUser`) and GET /main/init. Each adds its
 * `email` (a sign-in keeps `null` for a phone-only account, init answers `''`), and init adds the
 * profile.
 */
export const UserBaseSchema = type({
    id: EntityIdSchema,
    name: 'string',
    'phone?': 'string | null',
    emailVerified: 'boolean',
    'emailVerifiedAt?': IsoDateTimeSchema.or('null'),
    'avatar?': 'string | null',
    'role?': RoleSchema,
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
})
export type UserBase = typeof UserBaseSchema.infer

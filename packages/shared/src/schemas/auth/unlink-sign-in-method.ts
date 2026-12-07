import { type } from '@arktype/type'
import { EntityIdSchema } from '../../brands/index.js'

// Removing a linked sign-in method. Allowed by a fresh
// step-up proof of the session (POST /auth/reauth), or a recent OAuth sign-in of an account
// without a password.
export const UnlinkSignInMethodInputSchema = type({
    id: EntityIdSchema,
    '+': 'reject',
})

export type UnlinkSignInMethodInput = typeof UnlinkSignInMethodInputSchema.infer

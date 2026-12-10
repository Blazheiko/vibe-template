import { type } from '@arktype/type'

// An administrator resets the second factors of
// another account; the reason goes to the audit log.
export const ResetUserMfaInputSchema = type({
    reason: 'string >= 3 & string <= 200',
    '+': 'reject',
})

export type ResetUserMfaInput = typeof ResetUserMfaInputSchema.infer

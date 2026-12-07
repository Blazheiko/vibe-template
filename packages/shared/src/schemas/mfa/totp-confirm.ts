import { type } from '@arktype/type'

// The confirmation of a TOTP setup.
export const TotpConfirmInputSchema = type({
    enrollmentId: 'string >= 1 & string <= 32',
    code: 'string >= 6 & string <= 10',
    '+': 'reject',
})

export type TotpConfirmInput = typeof TotpConfirmInputSchema.infer

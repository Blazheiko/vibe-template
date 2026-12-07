import { type } from '@arktype/type'
import { EmailInputSchema } from './email.js'

// Allowed by a fresh step-up proof of the session.
export const LinkEmailStartInputSchema = type({
    email: EmailInputSchema,
    '+': 'reject',
})

export type LinkEmailStartInput = typeof LinkEmailStartInputSchema.infer

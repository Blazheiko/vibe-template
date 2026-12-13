import { ErrorReason } from '../errors/reasons.js'

// The `reason` of every refusal of the MFA flows: the `mfa` group of the error reason catalog
// (errors/reasons.ts), where each value is described.
export const MFA_REASONS = ErrorReason.mfa

export type MfaReason = (typeof MFA_REASONS)[keyof typeof MFA_REASONS]

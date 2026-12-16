// Auth (docs/plan/template-simplification-plan.md, Ф3): the public surface of the feature.
// - The session list of the account renews the caller's session through authService after it
//   ends the other sessions, and retires the pending password resets in the same transaction.
// - The start-up prepares the dummy password hash, so the first sign-in of an unknown identifier
//   costs what a wrong password costs.
// - The OAuth sign-in hands an unverified account to the owner of its mailbox (account claim)
//   and marks the address verified through emailVerificationService.
// The routes reach http-routes.ts through routes.ts and the token clean-up job reaches the job
// registry through jobs.ts (layering.spec.ts).

export { authService } from './auth-service.js'
export { getDummyPasswordHash } from './dummy-password-hash.js'
export {
    addressMatches,
    claimEvent,
    claimLocked,
    destroySessionsQuietly,
} from './account-claim-service.js'
export {
    emailVerificationService,
    verifyLinkEmailJob,
    verifyRegistrationEmailJob,
} from './email-verification-service.js'
export { passwordResetEmailJob, passwordResetRequestJob } from './password-reset-service.js'
export { retirePendingResets } from './phone-challenge-service.js'

// Auth (docs/plan/template-simplification-plan.md, Ф3): the public surface of the feature.
// - The session list of the account renews the caller's session through authService after it
//   ends the other sessions.
// - The start-up prepares the dummy password hash, so the first sign-in of an unknown identifier
//   costs what a wrong password costs.
// - The password change, reset, email verification and link handlers of controllers/http/auth
//   call authService and getSessionIdForPhoneBoundFlow.
// The routes reach http-routes.ts through routes.ts (layering.spec.ts).

export { authService } from './auth-service.js'
export { getDummyPasswordHash } from './dummy-password-hash.js'
export { getSessionIdForPhoneBoundFlow } from './phone-bound-session.js'

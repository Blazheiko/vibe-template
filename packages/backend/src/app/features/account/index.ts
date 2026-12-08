// Account (docs/plan/template-simplification-plan.md, Ф3): the public surface of the feature.
// The init answer reads the profile through accountService; the start-up registers
// sessionDeletionLock for the session layer, so every deletion of a session record takes the same
// user row lock as ending a session from the list. The routes reach http-routes.ts through
// routes.ts (layering.spec.ts).

export { accountService } from './account-service.js'
export { sessionDeletionLock } from './session-list-service.js'

// MFA (docs/plan/template-simplification-plan.md, Ф3): the public surface of the feature. The
// second sign-in step and the step-up record a passkey counter that went back through
// recordCounterRegression, as the passwordless sign-in does. The routes reach http-routes.ts
// through routes.ts (layering.spec.ts).

export { recordCounterRegression } from './passkey-sign-in-service.js'

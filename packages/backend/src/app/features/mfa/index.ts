// MFA (docs/plan/template-simplification-plan.md, Ф3): the public surface of the feature.
// - The password and OAuth sign-ins ask startSecondStepIfRequired before they sign the browser
//   in; a pending OAuth link rides on the ticket of the second step.
// - The start-up registers retireCompletedTicket for the session layer: the browser came back
//   with the session its second step created.
// - The administrator's route and the CLI reset the second factors of an account through
//   mfaResetService.
// The routes reach http-routes.ts through routes.ts (layering.spec.ts).

export {
    retireCompletedTicket,
    startSecondStepIfRequired,
    type SecondStepMethod,
    type SecondStepRequired,
} from './mfa-sign-in-service.js'
export type { PendingOAuthLink } from './mfa-ticket.js'
export { mfaResetService } from './mfa-reset-service.js'

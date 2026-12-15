// OAuth sign-in (docs/plan/template-simplification-plan.md, Ф3): the public surface of the feature.
// What OAuth adds to the base reaches app/ports through oauthPorts (app/modules/oauth/ports.ts). The
// routes reach http-routes.ts through app/modules/oauth/routes.ts (layering.spec.ts).

export { oauthPorts } from './oauth-ports-service.js'
export { oauthVerifyLinkEmailJob } from './oauth-link-mail-service.js'

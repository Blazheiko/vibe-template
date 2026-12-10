// OAuth sign-in (docs/plan/template-simplification-plan.md, Ф3): the public surface of the feature.
// What OAuth adds to the base reaches app/ports through oauthPorts. The routes reach http-routes.ts
// through routes.ts (layering.spec.ts).

export { oauthPorts } from './oauth-ports-service.js'

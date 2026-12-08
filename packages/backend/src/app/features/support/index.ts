// Support (docs/plan/template-simplification-plan.md, Ф3): the public surface of the feature. The
// HTTP routes reach http-routes.ts through routes.ts, the WS chat routes reach ws-routes.ts
// through ws-routes.ts (layering.spec.ts).

export { supportService } from './support-service.js'

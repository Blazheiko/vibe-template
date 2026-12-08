// Support (docs/plan/template-simplification-plan.md, Ф3): the public surface of the feature. The
// WS chat handlers (controllers/ws/support-controller.ts, on WS contracts) admit and run a chat
// message through supportService. The HTTP routes reach http-routes.ts through routes.ts
// (layering.spec.ts).

export { supportService } from './support-service.js'

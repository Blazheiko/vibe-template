// Admin (docs/plan/template-simplification-plan.md, Ф3): the public surface of the feature. The WS
// presence (services/communication/ws-presence-service.ts) pushes a user who came online to the
// admin channel as adminOnlineUsersService describes them. The HTTP routes reach http-routes.ts
// through routes.ts, the WS routes of the admin channel reach ws-routes.ts through ws-routes.ts
// (layering.spec.ts).

export { adminOnlineUsersService } from './admin-online-users-service.js'

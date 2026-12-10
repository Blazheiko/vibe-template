// The notification center (docs/plan/template-simplification-plan.md, Ф3): the public surface of
// the feature. Code outside app/features/notifications/ imports this file only, and
// two registries take its other entries: app/routes/http-routes.ts its routes.ts and
// app/scheduler/jobs/index.ts its jobs.ts (layering.spec.ts). Its repositories, controller and
// transformer stay inside. This file stays light: a service that notifies a user loads neither
// the HTTP layer nor the retention job.

export { userNotificationService, type SecurityEvent } from './user-notification-service.js'

import {
    EmptyFormInputSchema,
    ListNotificationsQuerySchema,
    ReadAllNotificationsInputSchema,
    UpdateNotificationPreferenceInputSchema,
} from 'shared/schemas'
import {
    ListNotificationsResponseSchema,
    MarkNotificationReadResponseSchema,
    NotificationPreferencesResponseSchema,
    ReadAllNotificationsResponseSchema,
    UnreadNotificationsCountResponseSchema,
} from 'shared/responses'
import { notificationContracts } from 'shared/contracts'

import NotificationController from '#app/controllers/http/notifications/notification-controller.js'
import {
    authenticatedGroup,
    defineAuthenticatedRoute,
    fromResult,
} from '#app/routing/contract-route.js'

// The notification center: each route names its contract and its schemas here, not in the
// schema registry (docs/adr/0005-route-contracts.md, "Схеми біля маршруту").
export const notificationRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: notificationContracts.list,
            schemas: {
                query: ListNotificationsQuerySchema,
                response: ListNotificationsResponseSchema,
            },
            handler: fromResult(NotificationController.list),
            description: 'A page of the notifications of the current user, newest first',
        }),
        defineAuthenticatedRoute({
            contract: notificationContracts.unreadCount,
            schemas: { response: UnreadNotificationsCountResponseSchema },
            handler: fromResult(NotificationController.unreadCount),
            description: 'The unread notification count of the current user, up to 100',
        }),
        defineAuthenticatedRoute({
            contract: notificationContracts.readAll,
            schemas: {
                body: ReadAllNotificationsInputSchema,
                response: ReadAllNotificationsResponseSchema,
            },
            handler: fromResult(NotificationController.readAll),
            description: 'Mark every notification up to an id read',
        }),
        defineAuthenticatedRoute({
            contract: notificationContracts.getPreferences,
            schemas: { response: NotificationPreferencesResponseSchema },
            handler: fromResult(NotificationController.getPreferences),
            description: 'The notification channels of each category',
        }),
        defineAuthenticatedRoute({
            contract: notificationContracts.updatePreference,
            schemas: {
                body: UpdateNotificationPreferenceInputSchema,
                response: NotificationPreferencesResponseSchema,
            },
            handler: fromResult(NotificationController.updatePreference),
            description: 'Turn one channel of a category on or off',
        }),
        defineAuthenticatedRoute({
            contract: notificationContracts.markRead,
            schemas: { body: EmptyFormInputSchema, response: MarkNotificationReadResponseSchema },
            handler: fromResult(NotificationController.markRead),
            description: 'Mark one notification read; answers its link (idempotent)',
        }),
    ],
    description: 'Notification center',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'notifications',
})

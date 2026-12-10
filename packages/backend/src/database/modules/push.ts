import {
    bigint,
    bigserial,
    boolean,
    index,
    jsonb,
    pgEnum,
    pgTable,
    text,
    timestamp,
    varchar,
} from 'drizzle-orm/pg-core'

import type { PushNotificationLogId, PushSubscriptionId, UserId } from '../ids.js'
import { users } from '../schema.js'

// The tables of the `push` module (modules/push/module.json): its own schema file, read by
// drizzle-kit next to schema.ts (drizzle.config.ts). The module's migration creates them
// (drizzle/migrations/*_push_module); a project without the module has neither this file nor
// that migration. Only the module itself imports this file.

export const pushNotificationStatusEnum = pgEnum('push_notification_status', [
    'SENT',
    'FAILED',
    'PENDING',
])

export const pushSubscriptions = pgTable(
    'push_subscriptions',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<PushSubscriptionId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        endpoint: varchar('endpoint', { length: 500 }).notNull().unique(),
        p256dhKey: text('p256dh_key').notNull(),
        authKey: text('auth_key').notNull(),
        userAgent: text('user_agent'),
        ipAddress: varchar('ip_address', { length: 45 }),
        isActive: boolean('is_active').notNull().default(true),
        createdAt: timestamp('created_at').notNull().defaultNow(),
        updatedAt: timestamp('updated_at')
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
        lastUsedAt: timestamp('last_used_at'),
        deviceType: varchar('device_type', { length: 50 }),
        browserName: varchar('browser_name', { length: 100 }),
        browserVersion: varchar('browser_version', { length: 50 }),
        osName: varchar('os_name', { length: 100 }),
        osVersion: varchar('os_version', { length: 50 }),
        timezone: varchar('timezone', { length: 50 }),
    },
    (table) => [index('push_subscriptions_user_id_fkey').on(table.userId)],
)

export const pushNotificationLogs = pgTable(
    'push_notifications_log',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<PushNotificationLogId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .references(() => users.id, {
                onDelete: 'set null',
            }),
        subscriptionId: bigint('subscription_id', { mode: 'bigint' })
            .$type<PushSubscriptionId>()
            .references(() => pushSubscriptions.id, { onDelete: 'set null' }),
        messageTitle: varchar('message_title', { length: 255 }),
        messageBody: text('message_body'),
        messageData: jsonb('message_data'),
        sentAt: timestamp('sent_at').notNull().defaultNow(),
        status: pushNotificationStatusEnum('status'),
        errorMessage: text('error_message'),
        // Written by push-notification-sender-service.ts.
        responseData: jsonb('response_data').$type<{ statusCode?: number | null } | null>(),
    },
    (table) => [
        index('push_notifications_log_user_id_fkey').on(table.userId),
        index('push_notifications_log_subscription_id_fkey').on(table.subscriptionId),
    ],
)

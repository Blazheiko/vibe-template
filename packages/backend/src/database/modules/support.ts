import {
    bigint,
    bigserial,
    boolean,
    customType,
    index,
    integer,
    jsonb,
    pgEnum,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    varchar,
} from 'drizzle-orm/pg-core'

import { EMBEDDING_COLUMN_DIMENSIONS } from '../embedding-dimensions.js'
import type { SupportArticleId, SupportMessageId, UserId } from '../ids.js'
import { users } from '../schema.js'

// The tables of the `support` module (modules/support/module.json): its own schema file, read by
// drizzle-kit next to schema.ts (drizzle.config.ts). The module's migration creates them, after
// installing pgvector (drizzle/migrations/*_support_module); a project without the module has
// neither this file nor that migration.

export const chatRoleEnum = pgEnum('chat_role', ['user', 'assistant'])

const vector1536 = customType<{ data: string | null; driverData: string | null }>({
    dataType() {
        return `vector(${String(EMBEDDING_COLUMN_DIMENSIONS)})`
    },
})

export const supportKnowledgeBase = pgTable(
    'support_knowledge_base',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<SupportArticleId>().primaryKey(),
        title: varchar('title', { length: 255 }).notNull(),
        content: text('content').notNull(),
        category: varchar('category', { length: 100 }),
        embedding: vector1536('embedding'),
        screenshotKey: varchar('screenshot_key', { length: 500 }),
        screenshotMime: varchar('screenshot_mime', { length: 50 }),
        // The version of title + content. The UPDATE that changes the text bumps
        // it and clears the embedding; a vector is stored only for the version it was made from.
        contentVersion: integer('content_version').notNull().default(1),
        isActive: boolean('is_active').notNull().default(true),
        createdAt: timestamp('created_at').notNull().defaultNow(),
        updatedAt: timestamp('updated_at')
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [index('support_kb_category_idx').on(table.category)],
)

export const supportChatHistory = pgTable(
    'support_chat_history',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<SupportMessageId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        role: chatRoleEnum('role').notNull(),
        content: text('content').notNull(),
        screenshots: jsonb('screenshots'),
        // The id the client gave a user message. A resend of the same message carries the
        // same id, so one message is stored once. Null for assistant rows and for messages
        // from a client that sends no id (several NULLs do not collide in a unique index).
        clientMessageId: varchar('client_message_id', { length: 64 }),
        createdAt: timestamp('created_at').notNull().defaultNow(),
    },
    (table) => [
        // The history of one user, newest first (the chat loads the tail); the leading user_id
        // also serves every lookup by user alone.
        index('support_chat_history_user_created_idx').on(table.userId, table.createdAt),
        uniqueIndex('support_chat_history_client_message_uidx').on(
            table.userId,
            table.clientMessageId,
        ),
    ],
)

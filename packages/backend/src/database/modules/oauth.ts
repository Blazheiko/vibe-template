import { bigint, bigserial, index, pgTable, timestamp, unique, varchar } from 'drizzle-orm/pg-core'
import type { OAuthProvider } from 'shared/responses'

import type { OAuthAccountId, OneTimeTokenRowId, UserId } from '../ids.js'
// A relative import (drizzle-kit loads the schema without the # aliases); app/shared/domain has none.
import type { SessionBindingHash, TokenHash } from '../../app/shared/domain/secrets.js'
import type { NormalizedEmail } from '../../app/shared/domain/email.js'
import { users } from '../schema.js'

// The tables of the `oauth` module (modules/oauth/module.json): its own schema file, read by
// drizzle-kit next to schema.ts (drizzle.config.ts). The module's migration creates them
// (drizzle/migrations/*_oauth_module); a project without the module has neither this file nor
// that migration. Only the module itself imports this file.

export const oauthAccounts = pgTable(
    'oauth_accounts',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<OAuthAccountId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        provider: varchar('provider', { length: 50 }).$type<OAuthProvider>().notNull(),
        providerUserId: varchar('provider_user_id', { length: 255 }).notNull(),
        providerEmail: varchar('provider_email', { length: 255 }).$type<NormalizedEmail>(),
        providerName: varchar('provider_name', { length: 255 }),
        providerAvatar: varchar('provider_avatar', { length: 500 }),
        createdAt: timestamp('created_at').notNull().defaultNow(),
        updatedAt: timestamp('updated_at')
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [
        unique('oauth_accounts_provider_provider_user_id_key').on(
            table.provider,
            table.providerUserId,
        ),
        index('oauth_accounts_user_id_fkey').on(table.userId),
    ],
)

/**
 * A pending link of an OAuth identity to an existing account, confirmed by a
 * mailed one-time link. The provider's profile is kept so the link can be created on
 * confirmation; the provider's tokens are not. The confirmation must come from the browser
 * session that started the sign-in (`session_binding_hash`).
 */
export const oauthLinkVerifications = pgTable(
    'oauth_link_verifications',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<OneTimeTokenRowId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        provider: varchar('provider', { length: 50 }).$type<OAuthProvider>().notNull(),
        providerUserId: varchar('provider_user_id', { length: 255 }).notNull(),
        providerEmail: varchar('provider_email', { length: 255 })
            .$type<NormalizedEmail>()
            .notNull(),
        providerName: varchar('provider_name', { length: 255 }),
        providerAvatar: varchar('provider_avatar', { length: 500 }),
        // The account's address when the link was issued: confirmed only while it is unchanged.
        targetEmail: varchar('target_email', { length: 255 }).$type<NormalizedEmail>().notNull(),
        sessionBindingHash: varchar('session_binding_hash', { length: 64 })
            .$type<SessionBindingHash>()
            .notNull(),
        tokenHash: varchar('token_hash', { length: 64 }).$type<TokenHash>().notNull(),
        expiresAt: timestamp('expires_at').notNull(),
        usedAt: timestamp('used_at'),
        createdAt: timestamp('created_at').notNull().defaultNow(),
    },
    (table) => [
        unique('oauth_link_verifications_token_hash_key').on(table.tokenHash),
        index('oauth_link_verifications_user_id_provider_idx').on(table.userId, table.provider),
        index('oauth_link_verifications_expires_at_idx').on(table.expiresAt),
    ],
)

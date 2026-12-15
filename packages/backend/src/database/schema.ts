import {
    pgTable,
    bigserial,
    bigint,
    varchar,
    boolean,
    timestamp,
    text,
    pgEnum,
    integer,
    index,
    unique,
    uniqueIndex,
    jsonb,
    smallint,
    check,
    uuid,
    primaryKey,
    bytea,
} from 'drizzle-orm/pg-core'

import type {
    AuditEventId,
    MfaRecoveryCodeId,
    NotificationId,
    OneTimeTokenRowId,
    PasskeyId,
    QueueJobRowId,
    SmsChallengeId,
    TotpFactorId,
    UserId,
    UserOnlineId,
} from './ids.js'
// A relative import (drizzle-kit loads the schema without the # aliases); app/shared/domain has none.
import {
    newSessionToken,
    type OtpHash,
    type RecoveryCodeHash,
    type SessionToken,
    type TokenHash,
} from '../app/shared/domain/secrets.js'
import type { NormalizedEmail } from '../app/shared/domain/email.js'
import { sql, type SQL } from 'drizzle-orm'
import { newSmsChallengeId } from '../app/shared/domain/ids.js'
import {
    COLOR_THEMES,
    type ColorTheme,
    FONT_SIZE_MAX,
    FONT_SIZE_MIN,
    type Theme,
    THEMES,
} from 'shared/enums'
import {
    AUDIT_ACTOR_KINDS,
    type AuditAction,
    type AuditJsonObject,
    type AuditTargetType,
} from 'shared/audit'
import type { Milliseconds } from 'shared/brand'
import type { PasskeyDeviceType } from 'shared/responses'
import { ROLES } from 'shared/access'
import {
    NOTIFICATION_CATEGORIES,
    NOTIFICATION_CHANNELS,
    type NotificationCategory,
    type NotificationChannel,
    type NotificationKind,
    NOTIFICATION_KIND_NAMES,
} from 'shared/notifications'

// The roles of the catalog in shared/access, in its order.
export const userRoleEnum = pgEnum('user_role', ROLES)
export const smsAuthChallengeFlowEnum = pgEnum('sms_auth_challenge_flow', [
    'register_phone',
    'reset_phone',
    'link_phone',
])
export const auditActorKindEnum = pgEnum('audit_actor_kind', AUDIT_ACTOR_KINDS)
export const userAppTypeEnum = pgEnum('user_app_type', ['web', 'pwa'])
export const users = pgTable(
    'users',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<UserId>().primaryKey(),
        name: varchar('name', { length: 100 }).notNull(),
        email: varchar('email', { length: 255 }).$type<NormalizedEmail>(),
        emailVerifiedAt: timestamp('email_verified_at'),
        password: varchar('password', { length: 255 }),
        phone: varchar('phone', { length: 20 }).unique(),
        avatar: varchar('avatar', { length: 500 }),
        role: userRoleEnum('role').notNull().default('user'),
        // The WebAuthn user.id of the account's passkeys: 32 random bytes made with
        // the first passkey, never the user id or the email. NULL until then.
        webauthnUserHandle: bytea('webauthn_user_handle').unique(),
        sessionToken: varchar('session_token', { length: 24 })
            .$type<SessionToken>()
            .notNull()
            .unique()
            .$defaultFn(newSessionToken),
        createdAt: timestamp('created_at').notNull().defaultNow(),
        updatedAt: timestamp('updated_at')
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [
        uniqueIndex('users_email_unique_non_null_idx')
            .on(sql`LOWER(${table.email})`)
            .where(sql`${table.email} IS NOT NULL`),
        // A staff role only on an account with a verified email. An
        // unverified account can be claimed by the owner of its address (claimLocked keeps the
        // role), so a role given before the verification would move with the account.
        check(
            'users_staff_role_verified_email',
            sql`${table.role} = 'user' OR ${table.emailVerifiedAt} IS NOT NULL`,
        ),
    ],
)

const sqlStringList = (values: readonly string[]): SQL =>
    sql.raw(values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', '))

/**
 * The interface preferences of a user: one row per user, created by the first
 * PATCH /account/profile. A NULL preference is "no choice": the client shows its default.
 * Kept out of `users`, whose row every session check reads. `revision` grows by one with every
 * profile change, the name included; it has no default, the upsert always sets it.
 */
export const userPreferences = pgTable(
    'user_preferences',
    {
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .primaryKey()
            .references(() => users.id, { onDelete: 'cascade' }),
        locale: varchar('locale', { length: 8 }),
        timeZone: varchar('time_zone', { length: 64 }),
        theme: varchar('theme', { length: 16 }).$type<Theme>(),
        colorTheme: varchar('color_theme', { length: 32 }).$type<ColorTheme>(),
        fontSize: smallint('font_size'),
        revision: bigint('revision', { mode: 'bigint' }).notNull(),
        updatedAt: timestamp('updated_at').notNull().defaultNow(),
    },
    (table) => [
        check('user_preferences_theme_check', sql`${table.theme} IN (${sqlStringList(THEMES)})`),
        check(
            'user_preferences_color_theme_check',
            sql`${table.colorTheme} IN (${sqlStringList(COLOR_THEMES)})`,
        ),
        check(
            'user_preferences_font_size_check',
            sql`${table.fontSize} BETWEEN ${sql.raw(String(FONT_SIZE_MIN))} AND ${sql.raw(String(FONT_SIZE_MAX))}`,
        ),
        check('user_preferences_revision_check', sql`${table.revision} >= 1`),
    ],
)

export const userOnline = pgTable(
    'user_online',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<UserOnlineId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        sessionId: varchar('session_id', { length: 255 }),
        socketUuid: varchar('socket_uuid', { length: 64 }).notNull().unique(),
        role: userRoleEnum('role'),
        ipAddress: varchar('ip_address', { length: 45 }),
        userAgent: text('user_agent'),
        typeApp: userAppTypeEnum('type_app'),
        connectedAt: timestamp('connected_at').notNull(),
        disconnectedAt: timestamp('disconnected_at'),
        connectionDurationMs: bigint('connection_duration_ms', {
            mode: 'number',
        }).$type<Milliseconds>(),
        closeCode: integer('close_code'),
        isFirstConnection: boolean('is_first_connection').notNull().default(false),
        isLastConnection: boolean('is_last_connection'),
        createdAt: timestamp('created_at').notNull().defaultNow(),
        updatedAt: timestamp('updated_at')
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [
        index('user_online_user_id_idx').on(table.userId),
        index('user_online_user_id_connected_at_idx').on(table.userId, table.connectedAt),
        index('user_online_connected_at_idx').on(table.connectedAt),
        index('user_online_disconnected_at_idx').on(table.disconnectedAt),
    ],
)

// The notifications of a user, stored before any push. The text is built by the
// client from `kind` and `params`; `link` is a relative path of the application.
export const notifications = pgTable(
    'notifications',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<NotificationId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        // The CHECKs below admit only the catalog's values.
        category: varchar('category', { length: 32 }).$type<NotificationCategory>().notNull(),
        kind: varchar('kind', { length: 64 }).$type<NotificationKind>().notNull(),
        params: jsonb('params').$type<Record<string, unknown>>().notNull().default({}),
        link: varchar('link', { length: 512 }),
        createdAt: timestamp('created_at').notNull().defaultNow(),
        readAt: timestamp('read_at'),
    },
    (table) => [
        index('notifications_user_id_id_idx').on(table.userId, table.id.desc()),
        index('notifications_user_unread_idx')
            .on(table.userId, table.id.desc())
            .where(sql`${table.readAt} IS NULL`),
        index('notifications_created_at_idx').on(table.createdAt),
        check(
            'notifications_category_check',
            sql`${table.category} IN (${sqlStringList(NOTIFICATION_CATEGORIES)})`,
        ),
        check(
            'notifications_kind_check',
            sql`${table.kind} IN (${sqlStringList(NOTIFICATION_KIND_NAMES)})`,
        ),
        check('notifications_link_check', sql`${table.link} IS NULL OR ${table.link} LIKE '/%'`),
    ],
)

// A channel of a category the user changed. No row: the default of the catalog.
export const notificationPreferences = pgTable(
    'notification_preferences',
    {
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        category: varchar('category', { length: 32 }).$type<NotificationCategory>().notNull(),
        channel: varchar('channel', { length: 16 }).$type<NotificationChannel>().notNull(),
        enabled: boolean('enabled').notNull(),
        updatedAt: timestamp('updated_at').notNull().defaultNow(),
    },
    (table) => [
        primaryKey({ columns: [table.userId, table.category, table.channel] }),
        check(
            'notification_preferences_category_check',
            sql`${table.category} IN (${sqlStringList(NOTIFICATION_CATEGORIES)})`,
        ),
        check(
            'notification_preferences_channel_check',
            sql`${table.channel} IN (${sqlStringList(NOTIFICATION_CHANNELS)})`,
        ),
    ],
)

export const emailVerifications = pgTable(
    'email_verifications',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<OneTimeTokenRowId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        tokenHash: varchar('token_hash', { length: 64 }).$type<TokenHash>().notNull(),
        expiresAt: timestamp('expires_at').notNull(),
        usedAt: timestamp('used_at'),
        createdAt: timestamp('created_at').notNull().defaultNow(),
    },
    (table) => [
        unique('email_verifications_token_hash_key').on(table.tokenHash),
        index('email_verifications_user_id_idx').on(table.userId),
        index('email_verifications_expires_at_idx').on(table.expiresAt),
    ],
)

export const emailLinkVerifications = pgTable(
    'email_link_verifications',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<OneTimeTokenRowId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        targetEmail: varchar('target_email', { length: 255 }).$type<NormalizedEmail>().notNull(),
        tokenHash: varchar('token_hash', { length: 64 }).$type<TokenHash>().notNull(),
        expiresAt: timestamp('expires_at').notNull(),
        usedAt: timestamp('used_at'),
        createdAt: timestamp('created_at').notNull().defaultNow(),
    },
    (table) => [
        unique('email_link_verifications_token_hash_key').on(table.tokenHash),
        index('email_link_verifications_user_id_idx').on(table.userId),
        index('email_link_verifications_expires_at_idx').on(table.expiresAt),
    ],
)

export const passwordResetTokens = pgTable(
    'password_reset_tokens',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<OneTimeTokenRowId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        // The address the link was mailed to: a reset that claims an unverified
        // account proves this address, and only while it is still the account's one.
        targetEmail: varchar('target_email', { length: 255 }).$type<NormalizedEmail>(),
        tokenHash: varchar('token_hash', { length: 64 }).$type<TokenHash>().notNull(),
        expiresAt: timestamp('expires_at').notNull(),
        usedAt: timestamp('used_at'),
        createdAt: timestamp('created_at').notNull().defaultNow(),
    },
    (table) => [
        unique('password_reset_tokens_token_hash_key').on(table.tokenHash),
        index('password_reset_tokens_user_id_idx').on(table.userId),
        index('password_reset_tokens_expires_at_idx').on(table.expiresAt),
    ],
)

export const smsAuthChallenges = pgTable(
    'sms_auth_challenges',
    {
        id: varchar('id', { length: 24 })
            .$type<SmsChallengeId>()
            .primaryKey()
            .$defaultFn(newSmsChallengeId),
        flow: smsAuthChallengeFlowEnum('flow').notNull(),
        phone: varchar('phone', { length: 20 }).notNull(),
        codeHash: varchar('code_hash', { length: 255 }).$type<OtpHash>().notNull(),
        providerRequestId: varchar('provider_request_id', { length: 100 }),
        metadata: jsonb('metadata').$type<Record<string, unknown> | null>().default(null),
        attemptCount: integer('attempt_count').notNull().default(0),
        resendAvailableAt: timestamp('resend_available_at').notNull(),
        expiresAt: timestamp('expires_at').notNull(),
        confirmedAt: timestamp('confirmed_at'),
        invalidatedAt: timestamp('invalidated_at'),
        createdAt: timestamp('created_at').notNull().defaultNow(),
        updatedAt: timestamp('updated_at')
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [
        index('sms_auth_challenges_phone_flow_idx').on(table.phone, table.flow),
        index('sms_auth_challenges_expires_at_idx').on(table.expiresAt),
    ],
)

// The audit log. Rows are only inserted (a trigger of the migration refuses
// UPDATE) and deleted by the retention job. The user ids have no foreign key: an entry outlives
// the account it names. `occurred_at` has no default: every event is stamped with
// clock_timestamp() taken after the row lock of its change, so a forgotten stamp fails the insert
// instead of falling back to the start of the transaction. No IP, e-mail, phone or session id.
export const auditEvents = pgTable(
    'audit_events',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<AuditEventId>().primaryKey(),
        occurredAt: timestamp('occurred_at', { precision: 6 }).notNull(),
        actorKind: auditActorKindEnum('actor_kind').notNull(),
        actorUserId: bigint('actor_user_id', { mode: 'bigint' }).$type<UserId>(),
        actorRole: userRoleEnum('actor_role'),
        action: varchar('action', { length: 64 }).$type<AuditAction>().notNull(),
        targetType: varchar('target_type', { length: 32 }).$type<AuditTargetType>().notNull(),
        targetId: varchar('target_id', { length: 64 }).notNull(),
        targetUserId: bigint('target_user_id', { mode: 'bigint' }).$type<UserId>(),
        requestId: uuid('request_id'),
        changes: jsonb('changes').$type<AuditJsonObject>(),
        metadata: jsonb('metadata').$type<AuditJsonObject>(),
    },
    // DESC NULLS FIRST is what a plain `ORDER BY occurred_at DESC, id DESC` asks for, so the list
    // reads an index in its order; the retention job reads the first one backwards.
    (table) => [
        // The feed, the cursor and the retention job.
        index('audit_events_occurred_at_idx').on(
            table.occurredAt.desc().nullsFirst(),
            table.id.desc().nullsFirst(),
        ),
        index('audit_events_target_user_idx').on(
            table.targetUserId,
            table.occurredAt.desc().nullsFirst(),
            table.id.desc().nullsFirst(),
        ),
        index('audit_events_actor_user_idx').on(
            table.actorUserId,
            table.occurredAt.desc().nullsFirst(),
            table.id.desc().nullsFirst(),
        ),
        index('audit_events_target_idx').on(
            table.targetType,
            table.targetId,
            table.occurredAt.desc().nullsFirst(),
            table.id.desc().nullsFirst(),
        ),
        index('audit_events_action_idx').on(
            table.action,
            table.occurredAt.desc().nullsFirst(),
            table.id.desc().nullsFirst(),
        ),
        index('audit_events_request_id_idx')
            .on(table.requestId)
            .where(sql`${table.requestId} IS NOT NULL`),
    ],
)

// The TOTP factor of a user. One per user; a
// replacement is a new row (a new `id`, the version the second step and the recovery session
// name), written in the same transaction that deletes the previous one. `enrollment_id` makes the
// confirmation idempotent. The secret is sealed by vendor/utils/crypto/secret-box.ts with the user
// id as associated data.
export const totpFactors = pgTable(
    'totp_factors',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<TotpFactorId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        enrollmentId: varchar('enrollment_id', { length: 32 }).notNull(),
        secretCiphertext: bytea('secret_ciphertext').notNull(),
        keyId: varchar('key_id', { length: 16 }).notNull(),
        /** The last 30-second step a code of this version was accepted for (replay guard). */
        lastUsedStep: bigint('last_used_step', { mode: 'bigint' }).notNull(),
        confirmedAt: timestamp('confirmed_at').notNull(),
        createdAt: timestamp('created_at').notNull().defaultNow(),
    },
    (table) => [
        unique('totp_factors_user_id_unique').on(table.userId),
        unique('totp_factors_enrollment_id_unique').on(table.enrollmentId),
    ],
)

// The one-time recovery codes of a user, as HMAC-SHA256 with AUTH_OTP_HMAC_KEY.
// A regeneration voids the whole previous batch.
export const mfaRecoveryCodes = pgTable(
    'mfa_recovery_codes',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<MfaRecoveryCodeId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        codeHash: varchar('code_hash', { length: 64 }).$type<RecoveryCodeHash>().notNull(),
        batchId: varchar('batch_id', { length: 21 }).notNull(),
        usedAt: timestamp('used_at'),
        createdAt: timestamp('created_at').notNull().defaultNow(),
    },
    (table) => [
        unique('mfa_recovery_codes_user_code_unique').on(table.userId, table.codeHash),
        index('mfa_recovery_codes_unused_idx')
            .on(table.userId)
            .where(sql`${table.usedAt} IS NULL`),
    ],
)

// The passkeys of a user. `enrollment_id` makes
// the registration idempotent (a repeat after the commit returns the same key); `sign_count` only
// grows (0 means the authenticator keeps no counter).
export const webauthnCredentials = pgTable(
    'webauthn_credentials',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<PasskeyId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        credentialId: bytea('credential_id').notNull(),
        publicKey: bytea('public_key').notNull(),
        signCount: bigint('sign_count', { mode: 'bigint' })
            .notNull()
            .default(sql`0`),
        transports: text('transports').array(),
        aaguid: uuid('aaguid'),
        deviceType: varchar('device_type', { length: 16 }).$type<PasskeyDeviceType>().notNull(),
        backedUp: boolean('backed_up').notNull(),
        name: varchar('name', { length: 64 }).notNull(),
        enrollmentId: varchar('enrollment_id', { length: 32 }).notNull(),
        createdAt: timestamp('created_at').notNull().defaultNow(),
        lastUsedAt: timestamp('last_used_at'),
    },
    (table) => [
        unique('webauthn_credentials_credential_id_unique').on(table.credentialId),
        unique('webauthn_credentials_enrollment_id_unique').on(table.enrollmentId),
        index('webauthn_credentials_user_id_idx').on(table.userId),
    ],
)

/** The states of a queue job (vendor/queue, documentation/backend/queue.md). */
export const QUEUE_JOB_STATUSES = ['pending', 'running', 'done', 'dead'] as const
export type QueueJobStatus = (typeof QUEUE_JOB_STATUSES)[number]

// The background job queue. Times are `timestamp` in UTC like every table here, written from
// (clock_timestamp() AT TIME ZONE 'UTC') in the statement, never now() (fixed at the start of the
// transaction). A worker takes a row with FOR UPDATE SKIP LOCKED and owns its attempt through
// `claim_token` until `locked_until`; every transition out of `running` names that token. A
// sensitive job keeps its payload as `{ v, ct }` sealed by the secret box (key id in
// `payload_key_id`) and loses it, like every job its `dedupe_key`, once it is done or dead.
export const jobs = pgTable(
    'jobs',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<QueueJobRowId>().primaryKey(),
        name: varchar('name', { length: 100 }).notNull(),
        payload: jsonb('payload').$type<unknown>(),
        sensitive: boolean('sensitive').notNull().default(false),
        payloadKeyId: varchar('payload_key_id', { length: 16 }),
        status: varchar('status', { length: 16 }).$type<QueueJobStatus>().notNull(),
        claimToken: uuid('claim_token'),
        attempts: integer('attempts').notNull().default(0),
        maxAttempts: integer('max_attempts').notNull(),
        timeoutMs: integer('timeout_ms').notNull(),
        runAt: timestamp('run_at', { precision: 6 }).notNull(),
        lockedUntil: timestamp('locked_until', { precision: 6 }),
        lastError: varchar('last_error', { length: 1000 }),
        dedupeKey: varchar('dedupe_key', { length: 200 }),
        createdAt: timestamp('created_at', { precision: 6 }).notNull(),
        finishedAt: timestamp('finished_at', { precision: 6 }),
    },
    (table) => [
        // The claim: due pending rows, oldest first.
        index('jobs_pending_run_at_idx')
            .on(table.runAt)
            .where(sql`${table.status} = 'pending'`),
        // The reap: running rows past their lock.
        index('jobs_running_locked_until_idx')
            .on(table.lockedUntil)
            .where(sql`${table.status} = 'running'`),
        // The retention job.
        index('jobs_finished_at_idx')
            .on(table.finishedAt)
            .where(sql`${table.status} IN ('done', 'dead')`),
        // One open job per (type, key); a finished job no longer holds its key.
        uniqueIndex('jobs_name_dedupe_key_open_idx')
            .on(table.name, table.dedupeKey)
            .where(
                sql`${table.dedupeKey} IS NOT NULL AND ${table.status} IN ('pending', 'running')`,
            ),
        check('jobs_status_check', sql`${table.status} IN (${sqlStringList(QUEUE_JOB_STATUSES)})`),
        check(
            'jobs_attempts_check',
            sql`${table.attempts} >= 0 AND ${table.attempts} <= ${table.maxAttempts}`,
        ),
        check('jobs_max_attempts_check', sql`${table.maxAttempts} >= 1`),
        check('jobs_timeout_ms_check', sql`${table.timeoutMs} > 0`),
        // A running row has its attempt and its lock; no other row has either.
        check(
            'jobs_running_claim_check',
            sql`(${table.status} = 'running') = (${table.claimToken} IS NOT NULL AND ${table.lockedUntil} IS NOT NULL)`,
        ),
        // A sealed payload names its key.
        check(
            'jobs_payload_key_check',
            sql`${table.payloadKeyId} IS NULL OR (${table.sensitive} AND ${table.payload} IS NOT NULL)`,
        ),
    ],
)

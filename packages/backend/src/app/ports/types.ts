import type { UserId } from '#app/shared/domain/ids.js'
import type { ExpiredRowsRepository } from '#app/shared/auth/expired-rows-repository.js'
import type { RecordedAuditEvent } from '#app/services/audit/audit-service.js'
import type { AuditRequest } from '#app/services/audit/audit-actor.js'
import type { PendingOAuthLink } from '#app/features/mfa/index.js'
import type { DbExecutor, DbTransaction } from '#database/transaction.js'

// The ports of the base: what a module may add to base behaviour, each optional. A module fills
// them with one entry in the `ports` slot of app/ports/index.ts; the base calls whatever is there.
// Without an entry the base behaves as an application without the module: no linked sign-in
// methods, no module data to clean up, notifications without other channels.

/** What a module's clean-up on an account claim took away (the `auth.account.claimed` input). */
export interface ModuleClaimEffects {
    /** The provider of every OAuth link removed. */
    oauthRemoved: string[]
    pushSubscriptionsRemoved: number
}

/** A one-time token table of a module: retired on a claim, purged by auth-token-cleanup. */
export interface ModuleTokenRepository extends ExpiredRowsRepository {
    invalidatePendingByUserId(userId: UserId, executor?: DbExecutor): Promise<number>
}

/** The sign-in methods a module links to an account (OAuth identities). */
export interface SignInMethodSource {
    /**
     * How many ways into the account the module holds, read in `executor` (the caller holds the
     * user's row lock, so a removal running meanwhile is seen).
     */
    count(userId: UserId, executor: DbExecutor): Promise<number>
    /** The providers linked to the account, each once, sorted. */
    providers(userId: UserId): Promise<string[]>
    /**
     * Writes the link a sign-in decided, in the transaction of its MFA second step, and returns
     * the audit events of it (none when the link was taken meanwhile and so left out).
     */
    completePendingLink(
        tx: DbTransaction,
        userId: UserId,
        link: PendingOAuthLink,
        request: AuditRequest,
    ): Promise<RecordedAuditEvent[]>
}

/** A message of the notification center, as a delivery channel sends it. */
export interface NotificationMessage {
    title: string
    body: string
    /** Replaces an earlier message with the same tag on the device. */
    tag?: string
    url: string
    data?: Record<string, unknown>
}

/** A channel the notification center delivers through after storing (push). */
export interface NotificationChannel {
    /** The channel's name in the notification preferences (shared/notifications). */
    readonly preference: 'push'
    /** Best effort: a failure throws and is logged by the caller. */
    send(
        userId: UserId,
        message: NotificationMessage,
        options: { skipIfOnline: boolean },
    ): Promise<void>
}

/** What the logout request carried, for a module's action after the session ended. */
export interface LogoutInput {
    pushEndpoint?: string | undefined
}

export interface ModulePorts {
    /**
     * Deletes the module's data of a claimed account inside the claim's transaction (the user's
     * row is locked) and says what went.
     */
    readonly claimCleanup?: (
        userId: UserId,
        tx: DbTransaction,
    ) => Promise<Partial<ModuleClaimEffects>>
    /** Read when used, not when the module is loaded. */
    readonly tokenRepositories?: () => readonly ModuleTokenRepository[]
    readonly signInMethods?: SignInMethodSource
    /**
     * Runs once a logout really ended the session of `userId`. Best effort: a failure is logged
     * and the logout still succeeds.
     */
    readonly afterLogout?: (userId: UserId, input: LogoutInput) => Promise<void>
    readonly notificationChannel?: NotificationChannel
}

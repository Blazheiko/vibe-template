import { isValidEntityId, type Brand } from 'shared/brand'

// Branded ids of the rows (ADR 0007): one brand per table, so ids of two different tables do not
// mix up at compile time. Each id is declared here once, as a value and a type of one name:
//
//     export const NoteId = defineRowId('NoteId')
//     export type NoteId = RowIdOf<typeof NoteId>
//
// The type goes on the column (`.$type<NoteId>()` in database/schema.ts, a relative type import,
// since drizzle-kit loads the schema without the # aliases); the value holds the constructors,
// the only way an id from outside becomes branded: `NoteId.parse(raw)` for text from a request,
// `NoteId.of(raw)` for an id the app or the database wrote itself. A row read through Drizzle is
// branded by its column type already. app/shared/domain/ids.ts re-exports this module.

/** The constructors of one row id brand. */
export interface RowIdKind<B> {
    /**
     * The id from its decimal text (a path, a query, a cursor, a body), or null when the text is
     * not a row id (`isValidEntityId`: canonical digits, 1 … 2^63 − 1).
     */
    readonly parse: (raw: string | null | undefined) => B | null
    /**
     * The id from text or a bigint the app or the database wrote itself (a signed-in session, a
     * raw SQL result): anything that is not a row id there is corrupted state, so it throws.
     */
    readonly of: (raw: bigint | string) => B
}

/** The branded id type of a `defineRowId` declaration. */
export type RowIdOf<K> = K extends RowIdKind<infer B> ? B : never

/**
 * The brand and the constructors of the id of one table. One declaration per brand: a generic
 * `parseId<B>()` would let the caller pick the brand, which is the same unchecked cast.
 */
export function defineRowId<const Name extends string>(name: Name): RowIdKind<Brand<bigint, Name>> {
    type Id = Brand<bigint, Name>
    const parse = (raw: string | null | undefined): Id | null =>
        typeof raw === 'string' && isValidEntityId(raw) ? (BigInt(raw) as Id) : null
    return {
        parse,
        of: (raw: bigint | string): Id => {
            const id = parse(String(raw))
            if (id === null) throw new Error(`${name}.of: not a row id`)
            return id
        },
    }
}

/** The id of any table row: a bigint of one of the brands above, never a bare bigint. */
export type RowId = Brand<bigint, string>

export const UserId = defineRowId('UserId')
export type UserId = RowIdOf<typeof UserId>
export const OAuthAccountId = defineRowId('OAuthAccountId')
export type OAuthAccountId = RowIdOf<typeof OAuthAccountId>
export const UserOnlineId = defineRowId('UserOnlineId')
export type UserOnlineId = RowIdOf<typeof UserOnlineId>
/**
 * The id of a row of any of the four one-time token tables (email verifications, email link
 * verifications, password resets, OAuth link verifications): one brand for all four, since the
 * ids never leave one-time-token.ts and the token repository is shared.
 */
export const OneTimeTokenRowId = defineRowId('OneTimeTokenRowId')
export type OneTimeTokenRowId = RowIdOf<typeof OneTimeTokenRowId>
export const TotpFactorId = defineRowId('TotpFactorId')
export type TotpFactorId = RowIdOf<typeof TotpFactorId>
export const MfaRecoveryCodeId = defineRowId('MfaRecoveryCodeId')
export type MfaRecoveryCodeId = RowIdOf<typeof MfaRecoveryCodeId>
export const PasskeyId = defineRowId('PasskeyId')
export type PasskeyId = RowIdOf<typeof PasskeyId>
export const PushSubscriptionId = defineRowId('PushSubscriptionId')
export type PushSubscriptionId = RowIdOf<typeof PushSubscriptionId>
export const PushNotificationLogId = defineRowId('PushNotificationLogId')
export type PushNotificationLogId = RowIdOf<typeof PushNotificationLogId>
export const NotificationId = defineRowId('NotificationId')
export type NotificationId = RowIdOf<typeof NotificationId>
export const SupportArticleId = defineRowId('SupportArticleId')
export type SupportArticleId = RowIdOf<typeof SupportArticleId>
export const SupportMessageId = defineRowId('SupportMessageId')
export type SupportMessageId = RowIdOf<typeof SupportMessageId>
export const LlmSystemPromptId = defineRowId('LlmSystemPromptId')
export type LlmSystemPromptId = RowIdOf<typeof LlmSystemPromptId>
export const LlmTextUsageId = defineRowId('LlmTextUsageId')
export type LlmTextUsageId = RowIdOf<typeof LlmTextUsageId>
export const AuditEventId = defineRowId('AuditEventId')
export type AuditEventId = RowIdOf<typeof AuditEventId>
export const QueueJobRowId = defineRowId('QueueJobRowId')
export type QueueJobRowId = RowIdOf<typeof QueueJobRowId>

/**
 * sms_auth_challenges.id is a nanoid of 24 characters, not a bigserial: its constructors are in
 * app/shared/domain/ids.ts.
 */
export type SmsChallengeId = Brand<string, 'SmsChallengeId'>

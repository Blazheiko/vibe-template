import type { ErrorCode, ErrorReason } from 'shared/errors'
import type { AuditAction, AuditGroup, AuditProof, AuditTargetType } from 'shared/audit'
import type { ColorTheme } from 'shared/enums'
import type { NotificationKind } from 'shared/notifications'

// The locale sections that name every value of a shared list. Each section of en.ts
// `satisfies` its type, so a value missing from the section (or one the list no longer has) fails
// to compile; uk and pl are typed as `typeof en`. Keys are built the way the views build them:
// dots and hyphens become underscores.

type ReplaceAll<
    S extends string,
    F extends string,
    T extends string,
> = S extends `${infer Head}${F}${infer Tail}` ? `${Head}${T}${ReplaceAll<Tail, F, T>}` : S

export type NotificationKindTexts = Record<
    ReplaceAll<NotificationKind, '.', '_'>,
    { title: string; body: string }
>
export type AuditActionLabels = Record<ReplaceAll<AuditAction, '.', '_'>, string>
export type AuditGroupLabels = Record<ReplaceAll<AuditGroup, '-', '_'>, string>
export type AuditTargetTypeLabels = Record<AuditTargetType, string>
export type AuditProofLabels = Record<AuditProof, string>
export type PaletteNames = Record<ColorTheme, string>
/** One text per error `reason` of the catalog (shared/errors/reasons.ts). */
export type ErrorReasonTexts = Record<ErrorReason, string>
/** One text per ErrorCode: what is shown for a reason without a text (a newer backend). */
export type ErrorCodeTexts = Record<ErrorCode, string>

export { userRepository } from './user/user-repository.js'
export { userPreferencesRepository } from './user/user-preferences-repository.js'
export { totpFactorRepository } from './auth/totp-factor-repository.js'
export type { TotpFactorRow, NewTotpFactor } from './auth/totp-factor-repository.js'
export { recoveryCodeRepository } from './auth/recovery-code-repository.js'
export { webauthnCredentialRepository } from './auth/webauthn-credential-repository.js'
export type {
    WebAuthnCredentialRow,
    NewWebAuthnCredential,
    CounterOutcome,
} from './auth/webauthn-credential-repository.js'
export { emailVerificationRepository } from './auth/email-verification-repository.js'
export { emailLinkVerificationRepository } from './auth/email-link-verification-repository.js'
export { passwordResetRepository } from './auth/password-reset-repository.js'
export { userOnlineRepository } from './communication/user-online-repository.js'
export { smsAuthChallengeRepository } from './auth/sms-auth-challenge-repository.js'
export { auditEventsRepository } from './audit/audit-events-repository.js'

export type {
    UserPreferencesRow,
    UserPreferencesPatch,
    ProfileRow,
} from './user/user-preferences-repository.js'
export type {
    UserRow,
    UserInsert,
    UserUpdate,
    AdminUserListFilters,
} from './user/user-repository.js'
export type {
    UserOnlineRow,
    UserOnlineInsert,
    UserOnlineUpdate,
} from './communication/user-online-repository.js'
export type { ITokenRepository } from './auth/token-repository.js'
export type {
    EmailVerificationRow,
    EmailVerificationInsert,
} from './auth/email-verification-repository.js'
export type {
    EmailLinkVerificationRow,
    EmailLinkVerificationInsert,
} from './auth/email-link-verification-repository.js'
export type {
    PasswordResetTokenRow,
    PasswordResetTokenInsert,
} from './auth/password-reset-repository.js'
export type {
    SmsAuthChallengeRow,
    SmsAuthChallengeInsert,
    SmsAuthChallengeFlow,
} from './auth/sms-auth-challenge-repository.js'
export type {
    AuditEventRow,
    AuditEventInsert,
    AuditEventListRow,
    AuditEventFilters,
    AuditEventCursor,
} from './audit/audit-events-repository.js'

// The repositories of the modules (app/modules/<name>): each module exports its own here, one block
// per module.
// @module-slot repositories
export { llmUsageRepository } from './ai/usage/llm-usage-repository.js'
export type {
    LlmTextUsageRow,
    LlmTextUsageInsert,
    TextFeature,
    TextStatRow,
    TextFilter,
} from './ai/usage/llm-usage-repository.js'
export { oauthAccountRepository } from './oauth/oauth-account-repository.js'
export { oauthLinkVerificationRepository } from './oauth/oauth-link-verification-repository.js'
export type { OAuthAccountRow, OAuthAccountInsert } from './oauth/oauth-account-repository.js'
export type {
    OAuthLinkVerificationRow,
    OAuthLinkVerificationInsert,
} from './oauth/oauth-link-verification-repository.js'

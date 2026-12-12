export { userRepository } from '../shared/user/user-repository.js'
export { userPreferencesRepository } from '../shared/user/user-preferences-repository.js'
export { totpFactorRepository } from '../shared/auth/totp-factor-repository.js'
export type { TotpFactorRow, NewTotpFactor } from '../shared/auth/totp-factor-repository.js'
export { recoveryCodeRepository } from '../shared/auth/recovery-code-repository.js'
export { webauthnCredentialRepository } from '../shared/auth/webauthn-credential-repository.js'
export type {
    WebAuthnCredentialRow,
    NewWebAuthnCredential,
    CounterOutcome,
} from '../shared/auth/webauthn-credential-repository.js'
export { emailVerificationRepository } from '../shared/auth/email-verification-repository.js'
export { emailLinkVerificationRepository } from '../shared/auth/email-link-verification-repository.js'
export { passwordResetRepository } from '../shared/auth/password-reset-repository.js'
export { userOnlineRepository } from '../shared/communication/user-online-repository.js'
export { smsAuthChallengeRepository } from '../shared/auth/sms-auth-challenge-repository.js'
export { auditEventsRepository } from '../shared/audit/audit-events-repository.js'

export type {
    UserPreferencesRow,
    UserPreferencesPatch,
    ProfileRow,
} from '../shared/user/user-preferences-repository.js'
export type {
    UserRow,
    UserInsert,
    UserUpdate,
    AdminUserListFilters,
} from '../shared/user/user-repository.js'
export type {
    UserOnlineRow,
    UserOnlineInsert,
    UserOnlineUpdate,
} from '../shared/communication/user-online-repository.js'
export type { ITokenRepository } from '../shared/auth/token-repository.js'
export type {
    EmailVerificationRow,
    EmailVerificationInsert,
} from '../shared/auth/email-verification-repository.js'
export type {
    EmailLinkVerificationRow,
    EmailLinkVerificationInsert,
} from '../shared/auth/email-link-verification-repository.js'
export type {
    PasswordResetTokenRow,
    PasswordResetTokenInsert,
} from '../shared/auth/password-reset-repository.js'
export type {
    SmsAuthChallengeRow,
    SmsAuthChallengeInsert,
    SmsAuthChallengeFlow,
} from '../shared/auth/sms-auth-challenge-repository.js'
export type {
    AuditEventRow,
    AuditEventInsert,
    AuditEventListRow,
    AuditEventFilters,
    AuditEventCursor,
} from '../shared/audit/audit-events-repository.js'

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

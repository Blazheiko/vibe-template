import { seconds } from 'shared/brand'
import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'
import { NO_SMS_PROVIDER, isSmsProviderName } from '#app/shared/auth/sms-providers.js'

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts): AUTH_SMS_PROVIDER empty is no provider
// (`unsupported`), AUTH_OTP_HMAC_KEY empty is APP_KEY, AUTH_FAKE_SMS_CODE empty is not set (the fake
// provider then refuses to start).
export const AUTH_ENV_SPEC = declareEnv({
    AUTH_STRICT_REGISTRATION: 'default',
    AUTH_PHONE_ENABLED: 'default',
    AUTH_SMS_PROVIDER: 'default',
    AUTH_OTP_HMAC_KEY: 'default',
    AUTH_SMS_PROVIDER_ALLOW_FAKE: 'default',
    AUTH_FAKE_SMS_CODE: 'default',
    AUTH_SMS_CHALLENGE_TTL_SECONDS: 'default',
    AUTH_SMS_RESEND_COOLDOWN_SECONDS: 'default',
    AUTH_SMS_MAX_INVALID_ATTEMPTS: 'default',
    AUTH_SMS_MAX_CONFIRM_ATTEMPTS_PER_IP_PER_HOUR: 'default',
    AUTH_SMS_MAX_SENDS_PER_PHONE_PER_HOUR: 'default',
    AUTH_SMS_MAX_SENDS_PER_IP_PER_HOUR: 'default',
    AUTH_EMAIL_REGISTER_MAX_ATTEMPTS_PER_EMAIL_PER_HOUR: 'default',
    AUTH_EMAIL_REGISTER_MAX_ATTEMPTS_PER_IP_PER_HOUR: 'default',
    AUTH_EMAIL_LINK_MAX_ATTEMPTS_PER_TARGET_PER_HOUR: 'default',
    AUTH_EMAIL_LINK_MAX_ATTEMPTS_PER_USER_PER_HOUR: 'default',
    AUTH_EMAIL_LINK_COOLDOWN_SECONDS: 'default',
    AUTH_PHONE_LINK_MAX_ATTEMPTS_PER_USER_PER_HOUR: 'default',
})

const reader = createEnvReader(process.env, AUTH_ENV_SPEC)

const rawFakeSmsCode = reader.optional('AUTH_FAKE_SMS_CODE')

// AUTH_SMS_PROVIDER as written (blank is "no provider"); an unknown name is kept
// so validateRuntimeConfig can refuse it, and is never a provider.
const smsProvider = reader.optional('AUTH_SMS_PROVIDER') ?? NO_SMS_PROVIDER
const smsProviderName = isSmsProviderName(smsProvider) ? smsProvider : null

// Sign-in by number and password: no SMS is sent, the flag alone enables it.
const phonePasswordLogin = reader.bool('AUTH_PHONE_ENABLED', false)

export const authConfig = {
    strictRegistration: reader.bool('AUTH_STRICT_REGISTRATION', true),
    phonePasswordLogin,
    // Everything that sends a code: phone registration, linking, reset by SMS, the phone as the
    // MFA recovery contact. Needs the flag and an implemented provider.
    phoneSms: phonePasswordLogin && smsProviderName !== null,
    otpHmacKey: reader.optional('AUTH_OTP_HMAC_KEY'),
    smsChallengeTtlSeconds: seconds(
        reader.int('AUTH_SMS_CHALLENGE_TTL_SECONDS', 10 * 60, { min: 1 }),
    ),
    smsResendCooldownSeconds: seconds(
        reader.int('AUTH_SMS_RESEND_COOLDOWN_SECONDS', 60, { min: 0 }),
    ),
    // At least 1; with 0 no code, the right one included, could ever be accepted.
    smsMaxInvalidAttempts: reader.int('AUTH_SMS_MAX_INVALID_ATTEMPTS', 5, { min: 1 }),
    smsMaxConfirmAttemptsPerIpPerHour: reader.int(
        'AUTH_SMS_MAX_CONFIRM_ATTEMPTS_PER_IP_PER_HOUR',
        20,
        { min: 0 },
    ),
    // Accepted risk: anyone who knows a number spends this budget, and three starts
    // lock the owner out of SMS flows for the hour. It is what keeps SMS to a number, and their
    // cost, bounded; see documentation/backend/auth.md.
    smsMaxSendsPerPhonePerHour: reader.int('AUTH_SMS_MAX_SENDS_PER_PHONE_PER_HOUR', 3, { min: 0 }),
    smsMaxSendsPerIpPerHour: reader.int('AUTH_SMS_MAX_SENDS_PER_IP_PER_HOUR', 10, { min: 0 }),
    emailRegisterMaxAttemptsPerEmailPerHour: reader.int(
        'AUTH_EMAIL_REGISTER_MAX_ATTEMPTS_PER_EMAIL_PER_HOUR',
        3,
        { min: 0 },
    ),
    emailRegisterMaxAttemptsPerIpPerHour: reader.int(
        'AUTH_EMAIL_REGISTER_MAX_ATTEMPTS_PER_IP_PER_HOUR',
        10,
        { min: 0 },
    ),
    emailLinkMaxAttemptsPerTargetPerHour: reader.int(
        'AUTH_EMAIL_LINK_MAX_ATTEMPTS_PER_TARGET_PER_HOUR',
        3,
        { min: 0 },
    ),
    emailLinkMaxAttemptsPerUserPerHour: reader.int(
        'AUTH_EMAIL_LINK_MAX_ATTEMPTS_PER_USER_PER_HOUR',
        3,
        { min: 0 },
    ),
    emailLinkCooldownSeconds: reader.int('AUTH_EMAIL_LINK_COOLDOWN_SECONDS', 60, { min: 0 }),
    // Linking a phone tells the user whether the number is taken; this bounds how
    // many numbers one account can try, whatever IPs it uses.
    phoneLinkMaxAttemptsPerUserPerHour: reader.int(
        'AUTH_PHONE_LINK_MAX_ATTEMPTS_PER_USER_PER_HOUR',
        3,
        { min: 0 },
    ),
    smsProvider,
    smsProviderName,
    allowFakeSmsProvider: reader.bool('AUTH_SMS_PROVIDER_ALLOW_FAKE', false),
    fakeSmsCode: rawFakeSmsCode ?? '123456',
    fakeSmsCodeExplicitlySet: rawFakeSmsCode !== undefined,
    /** Every unreadable AUTH_* number or flag, or `null`; `validateRuntimeConfig` throws on it. */
    configError: reader.error,
} as const

import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'
import { type Milliseconds, ms, seconds, toMs } from 'shared/brand'
import { authConfig } from '#config/auth.js'
import type { ThrottlePolicy } from '#config/throttle-policy.js'
import { wsUpgradeShared, wsUpgradeThrottleConfigError } from '#config/ws-upgrade-throttle.js'

// Registry of shared (Redis) limits for sensitive actions. Per-process limits
// that protect an instance live in route `rateLimit` and config/rate-limit.ts.
// Services pass a policy and a key; scope, limit and window come only from here.

export type { ThrottlePolicy } from '#config/throttle-policy.js'

const HOUR_MS = ms(3_600_000)
// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts).
export const THROTTLE_POLICIES_ENV_SPEC = declareEnv({
    AUTH_CHANGE_PASSWORD_MAX_ATTEMPTS_PER_USER: 'default',
    AUTH_CHANGE_PASSWORD_WINDOW_SECONDS: 'default',
    AUTH_FORGOT_PASSWORD_MAX_REQUESTS_PER_EMAIL_PER_HOUR: 'default',
    AUTH_FORGOT_PASSWORD_MAX_REQUESTS_PER_IP_PER_HOUR: 'default',
    AUTH_LOGIN_MAX_ATTEMPTS_PER_IDENTIFIER: 'default',
    AUTH_LOGIN_MAX_ATTEMPTS_PER_IP: 'default',
    AUTH_LOGIN_UNVERIFIED_RESEND_INTERVAL_MS: 'default',
    AUTH_LOGIN_WINDOW_SECONDS: 'default',
    AUTH_MFA_VERIFY_MAX_ATTEMPTS_PER_USER: 'default',
    AUTH_MFA_VERIFY_WINDOW_SECONDS: 'default',
    AUTH_NEW_SIGN_IN_MAILS_PER_USER_PER_HOUR: 'default',
    AUTH_PROFILE_MAX_UPDATES_PER_USER_PER_10_MIN: 'default',
    AUTH_RESEND_VERIFICATION_MAX_PER_USER_PER_HOUR: 'default',
    AUTH_RESET_PASSWORD_MAX_ATTEMPTS_PER_IP_PER_HOUR: 'default',
    AUTH_RESET_PHONE_MAX_CODE_ATTEMPTS_PER_DAY: 'default',
    AUTH_VERIFICATION_MAIL_MAX_PER_USER_PER_DAY: 'default',
    AUTH_VERIFY_EMAIL_MAX_ATTEMPTS_PER_IP_PER_HOUR: 'default',
    AUTH_VERIFY_EMAIL_PASSWORD_MAX_ATTEMPTS_PER_HOUR: 'default',
    SUPPORT_CHAT_USER_RATE_LIMIT_MAX: 'default',
    SUPPORT_CHAT_USER_RATE_LIMIT_WINDOW_MS: 'default',
    SUPPORT_OPEN_CHAT_USER_RATE_LIMIT_MAX: 'default',
    SUPPORT_OPEN_CHAT_USER_RATE_LIMIT_WINDOW_MS: 'default',
})

const reader = createEnvReader(process.env, THROTTLE_POLICIES_ENV_SPEC)
const errors: string[] = []

const readInt = (name: string, fallback: number, min = 1): number =>
    reader.int(name, fallback, { min })

const fixedWindow = (
    scope: string,
    keyBy: ThrottlePolicy['keyBy'],
    limit: number,
    windowMs: Milliseconds,
): ThrottlePolicy => ({
    scope,
    keyBy,
    algorithm: 'fixed-window',
    limit,
    windowMs,
    onRedisError: 'reject',
})

export const throttlePolicies = {
    registerEmailIp: fixedWindow(
        'register_email_ip',
        'ip',
        authConfig.emailRegisterMaxAttemptsPerIpPerHour,
        HOUR_MS,
    ),
    registerEmailIdentifier: fixedWindow(
        'register_email_identifier',
        'email',
        authConfig.emailRegisterMaxAttemptsPerEmailPerHour,
        HOUR_MS,
    ),
    registerPhoneIp: fixedWindow(
        'register_phone_ip',
        'ip',
        authConfig.smsMaxSendsPerIpPerHour,
        HOUR_MS,
    ),
    /** One per-phone SMS bucket across register, reset and link flows. */
    smsSendPhone: fixedWindow(
        'sms_send_phone',
        'phone',
        authConfig.smsMaxSendsPerPhonePerHour,
        HOUR_MS,
    ),
    confirmPhoneIp: fixedWindow(
        'confirm_phone_ip',
        'ip',
        authConfig.smsMaxConfirmAttemptsPerIpPerHour,
        HOUR_MS,
    ),
    resetPhoneIp: fixedWindow('reset_phone_ip', 'ip', authConfig.smsMaxSendsPerIpPerHour, HOUR_MS),
    /**
     * The codes tried against one number in a phone password reset, in a day.
     * A challenge allows a few wrong codes and a number gets a few challenges an hour, which
     * renews for ever: hundreds of guesses a day at a 6-digit code. This budget does not renew
     * with a new challenge; a completed reset clears it.
     */
    resetPhoneCodeAttemptsPhone: fixedWindow(
        'reset_phone_code_attempts_phone',
        'phone',
        readInt('AUTH_RESET_PHONE_MAX_CODE_ATTEMPTS_PER_DAY', 10),
        ms(24 * HOUR_MS),
    ),
    confirmResetPhoneIp: fixedWindow(
        'confirm_reset_phone_ip',
        'ip',
        authConfig.smsMaxConfirmAttemptsPerIpPerHour,
        HOUR_MS,
    ),
    linkPhoneIp: fixedWindow('link_phone_ip', 'ip', authConfig.smsMaxSendsPerIpPerHour, HOUR_MS),
    linkPhoneUser: fixedWindow(
        'link_phone_user',
        'user',
        authConfig.phoneLinkMaxAttemptsPerUserPerHour,
        HOUR_MS,
    ),
    confirmLinkPhoneIp: fixedWindow(
        'confirm_link_phone_ip',
        'ip',
        authConfig.smsMaxConfirmAttemptsPerIpPerHour,
        HOUR_MS,
    ),
    linkEmailTarget: fixedWindow(
        'link_email_target',
        'email',
        authConfig.emailLinkMaxAttemptsPerTargetPerHour,
        HOUR_MS,
    ),
    linkEmailUser: fixedWindow(
        'link_email_user',
        'user',
        authConfig.emailLinkMaxAttemptsPerUserPerHour,
        HOUR_MS,
    ),
    linkEmailUserCooldown: fixedWindow(
        'link_email_user_cooldown',
        'user',
        1,
        toMs(seconds(authConfig.emailLinkCooldownSeconds)),
    ),
    /**
     * Login: every admitted attempt is consumed atomically before the user
     * lookup, so concurrent requests cannot all pass a free budget.
     */
    loginIp: {
        scope: 'login_ip',
        keyBy: 'ip',
        algorithm: 'fixed-window',
        limit: readInt('AUTH_LOGIN_MAX_ATTEMPTS_PER_IP', 20),
        windowMs: toMs(seconds(readInt('AUTH_LOGIN_WINDOW_SECONDS', 900))),
        onRedisError: 'reject',
    },
    /** Higher than loginIp, so one attacker cannot easily lock out an account. */
    loginIdentifier: {
        scope: 'login_identifier',
        keyBy: 'identifier',
        algorithm: 'fixed-window',
        limit: readInt('AUTH_LOGIN_MAX_ATTEMPTS_PER_IDENTIFIER', 40),
        windowMs: toMs(seconds(readInt('AUTH_LOGIN_WINDOW_SECONDS', 900))),
        onRedisError: 'reject',
        resetOnSuccess: true,
    },
    /** Checking the current password: consumed before validatePassword. */
    changePasswordUser: {
        scope: 'change_password_user',
        keyBy: 'user',
        algorithm: 'fixed-window',
        limit: readInt('AUTH_CHANGE_PASSWORD_MAX_ATTEMPTS_PER_USER', 10),
        windowMs: toMs(seconds(readInt('AUTH_CHANGE_PASSWORD_WINDOW_SECONDS', 900))),
        onRedisError: 'reject',
        resetOnSuccess: true,
    },
    forgotPasswordIp: fixedWindow(
        'forgot_password_ip',
        'ip',
        readInt('AUTH_FORGOT_PASSWORD_MAX_REQUESTS_PER_IP_PER_HOUR', 10),
        HOUR_MS,
    ),
    forgotPasswordEmail: fixedWindow(
        'forgot_password_email',
        'email',
        readInt('AUTH_FORGOT_PASSWORD_MAX_REQUESTS_PER_EMAIL_PER_HOUR', 3),
        HOUR_MS,
    ),
    resendVerificationUser: fixedWindow(
        'resend_verification_user',
        'user',
        readInt('AUTH_RESEND_VERIFICATION_MAX_PER_USER_PER_HOUR', 3),
        HOUR_MS,
    ),
    /**
     * Every verification mail sent again to one account in a day, whichever way
     * it was asked for (the resend button, a sign-in to an unverified account). The hourly
     * budget above renews every hour; without this one an address somebody else registered
     * could be mailed around the clock.
     */
    verificationMailUserDaily: fixedWindow(
        'verification_mail_user_daily',
        'user',
        readInt('AUTH_VERIFICATION_MAIL_MAX_PER_USER_PER_DAY', 5),
        ms(24 * HOUR_MS),
    ),
    /**
     * The verification mail sent again when the owner of an unverified account signs in with
     * the right password (the login itself answers 401). One per interval per account; it
     * also spends the hourly and daily budgets of the resend button.
     */
    loginUnverifiedResend: fixedWindow(
        'login_unverified_resend',
        'user',
        1,
        ms(readInt('AUTH_LOGIN_UNVERIFIED_RESEND_INTERVAL_MS', 300_000)),
    ),
    /** Guessing reset tokens. */
    resetPasswordIp: fixedWindow(
        'reset_password_ip',
        'ip',
        readInt('AUTH_RESET_PASSWORD_MAX_ATTEMPTS_PER_IP_PER_HOUR', 20),
        HOUR_MS,
    ),
    /** Guessing verification tokens. */
    verifyEmailIp: fixedWindow(
        'verify_email_ip',
        'ip',
        readInt('AUTH_VERIFY_EMAIL_MAX_ATTEMPTS_PER_IP_PER_HOUR', 20),
        HOUR_MS,
    ),
    /**
     * Wrong passwords on a registration link: the link confirms the account only
     * with its password, which must not become a way to guess it.
     */
    // Codes of the second sign-in step and of a
    // step-up, per user, spent before the code is checked.
    mfaVerifyUser: fixedWindow(
        'mfa_verify_user',
        'user',
        readInt('AUTH_MFA_VERIFY_MAX_ATTEMPTS_PER_USER', 10),
        toMs(seconds(readInt('AUTH_MFA_VERIFY_WINDOW_SECONDS', 900))),
    ),
    verifyEmailPasswordUser: fixedWindow(
        'verify_email_password_user',
        'user',
        readInt('AUTH_VERIFY_EMAIL_PASSWORD_MAX_ATTEMPTS_PER_HOUR', 5),
        HOUR_MS,
    ),
    /**
     * Profile changes of one user across all their sessions. The account page
     * saves preferences as they change, so the budget allows a burst; it bounds the writes
     * (and the emails that show the name) a stolen session can cause.
     */
    accountProfileUser: fixedWindow(
        'account_profile_user',
        'user',
        readInt('AUTH_PROFILE_MAX_UPDATES_PER_USER_PER_10_MIN', 30),
        ms(10 * 60 * 1000),
    ),
    /**
     * Mails about a new sign-in, per user. Repeated sign-ins must not turn into a
     * mail flood; the push is not limited.
     */
    newSignInMailUser: fixedWindow(
        'new_sign_in_mail_user',
        'user',
        readInt('AUTH_NEW_SIGN_IN_MAILS_PER_USER_PER_HOUR', 5),
        HOUR_MS,
    ),
    /** Support chat messages: each one costs several language-model calls. */
    supportChatUser: fixedWindow(
        'support_chat_user',
        'user',
        readInt('SUPPORT_CHAT_USER_RATE_LIMIT_MAX', 20),
        ms(readInt('SUPPORT_CHAT_USER_RATE_LIMIT_WINDOW_MS', 60_000)),
    ),
    /** Opening the support chat (the greeting is a language-model call). */
    supportOpenChatUser: fixedWindow(
        'support_open_chat_user',
        'user',
        readInt('SUPPORT_OPEN_CHAT_USER_RATE_LIMIT_MAX', 5),
        ms(readInt('SUPPORT_OPEN_CHAT_USER_RATE_LIMIT_WINDOW_MS', 60_000)),
    ),
    /** WS upgrade level 2 (config/ws-upgrade-throttle.ts: the core reads it from there). */
    wsUpgradeShared,
} as const satisfies Record<string, ThrottlePolicy>

export type ThrottlePolicyName = keyof typeof throttlePolicies

/** Registry-level checks: unique scopes, valid limits and windows. */
export const validateThrottlePolicies = (
    policies: Readonly<Record<string, ThrottlePolicy>>,
): string[] => {
    const problems: string[] = []
    const scopes = new Set<string>()
    for (const [name, policy] of Object.entries(policies)) {
        if (scopes.has(policy.scope)) {
            problems.push(`${name}: duplicate scope "${policy.scope}"`)
        }
        scopes.add(policy.scope)
        const minLimit = policy.disableable === true ? 0 : 1
        if (!Number.isSafeInteger(policy.limit) || policy.limit < minLimit) {
            problems.push(
                `${name}: limit must be an integer >= ${String(minLimit)}, got ${String(policy.limit)}`,
            )
        }
        if (!Number.isSafeInteger(policy.windowMs) || policy.windowMs <= 0) {
            problems.push(
                `${name}: windowMs must be a positive integer, got ${String(policy.windowMs)}`,
            )
        }
    }
    return problems
}

errors.push(...validateThrottlePolicies(throttlePolicies))

const problems = [
    ...(reader.error === null ? [] : [reader.error]),
    ...(wsUpgradeThrottleConfigError === null ? [] : [wsUpgradeThrottleConfigError]),
    ...errors,
]

export const throttlePolicyConfigError: string | null =
    problems.length > 0 ? problems.join('; ') : null

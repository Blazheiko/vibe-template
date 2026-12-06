// feat-351 (Р1): the SMS providers this backend implements. One list both selects the
// implementation (sms-verification-provider.ts) and tells whether SMS is available
// (config/auth.ts). This module imports nothing: config/auth.ts reads it, and the provider
// module reads config/auth.ts, so any import here would close a cycle.

export const SMS_PROVIDER_NAMES = ['fake'] as const

export type SmsProviderName = (typeof SMS_PROVIDER_NAMES)[number]

/** The value of AUTH_SMS_PROVIDER that means "no provider": SMS flows are off. */
export const NO_SMS_PROVIDER = 'unsupported'

export const isSmsProviderName = (value: string): value is SmsProviderName =>
    (SMS_PROVIDER_NAMES as readonly string[]).includes(value)

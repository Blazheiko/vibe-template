import { authConfig } from '#config/auth.js'
import type { SmsProviderName } from '#app/services/auth/sms-providers.js'

export type SmsVerificationFlow = 'register_phone' | 'reset_phone' | 'link_phone'

export interface IssueSmsVerificationInput {
    phone: string
    flow: SmsVerificationFlow
}

export interface IssueSmsVerificationResult {
    code: string
    providerRequestId: string
}

export interface SmsVerificationProvider {
    issueVerificationCode(input: IssueSmsVerificationInput): Promise<IssueSmsVerificationResult>
}

interface FakeSmsDelivery extends IssueSmsVerificationInput, IssueSmsVerificationResult {
    sentAt: Date
}

class FakeSmsVerificationProvider implements SmsVerificationProvider {
    private deliveries: FakeSmsDelivery[] = []

    issueVerificationCode(input: IssueSmsVerificationInput): Promise<IssueSmsVerificationResult> {
        const code = authConfig.fakeSmsCode
        const delivery = {
            ...input,
            code,
            providerRequestId: `fake-${String(this.deliveries.length + 1)}`,
            sentAt: new Date(),
        }

        this.deliveries.push(delivery)

        return Promise.resolve({
            code: delivery.code,
            providerRequestId: delivery.providerRequestId,
        })
    }

    latestForPhone(phone: string): FakeSmsDelivery | undefined {
        return [...this.deliveries].reverse().find((entry) => entry.phone === phone)
    }

    reset(): void {
        this.deliveries = []
    }
}

export const fakeSmsVerificationProvider = new FakeSmsVerificationProvider()

class UnsupportedSmsVerificationProvider implements SmsVerificationProvider {
    issueVerificationCode(): Promise<IssueSmsVerificationResult> {
        return Promise.reject(new Error('Unsupported SMS verification provider configuration'))
    }
}
/**
 * feat-351 (Р1): the implementation for a provider of the registry in sms-providers.ts; `null`
 * (no provider, AUTH_SMS_PROVIDER=unsupported) fails every send closed.
 */
export function createSmsVerificationProvider(
    name: SmsProviderName | null,
): SmsVerificationProvider {
    switch (name) {
        case 'fake':
            return fakeSmsVerificationProvider
        case null:
            return new UnsupportedSmsVerificationProvider()
    }
}

export const smsVerificationProvider: SmsVerificationProvider = createSmsVerificationProvider(
    authConfig.smsProviderName,
)

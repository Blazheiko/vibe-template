import { describe, expect, it } from 'vitest'

import { SMS_PROVIDER_NAMES, isSmsProviderName } from './sms-providers.js'

// feat-351 (Р1): the one list of implemented SMS providers.
describe('isSmsProviderName', () => {
    it('accepts every implemented provider', () => {
        for (const name of SMS_PROVIDER_NAMES) {
            expect(isSmsProviderName(name)).toBe(true)
        }
    })

    it.each(['unsupported', 'Fake', 'FAKE', 'twilo', '', ' fake'])('rejects %j', (value) => {
        expect(isSmsProviderName(value)).toBe(false)
    })
})

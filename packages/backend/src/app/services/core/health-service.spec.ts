import { describe, expect, it, vi } from 'vitest'

vi.mock('#config/cookies.js', () => ({
    default: {
        default: { path: '/', httpOnly: true, secure: true, maxAge: 3600, sameSite: 'Lax' },
    },
}))

import { createResponseData } from '#vendor/utils/network/response-data.js'
import { healthService } from './health-service.js'

// The demo route sets its header through setHeader, the documented way, so a second
// call replaces the value instead of sending the header twice.
describe('healthService.setHeaderAndCookie', () => {
    it('sets test-header once, however many times it runs', () => {
        const responseData = createResponseData()
        healthService.setHeaderAndCookie(responseData)
        healthService.setHeaderAndCookie(responseData)

        expect(responseData.headers).toEqual([{ name: 'test-header', value: 'test' }])
        expect([...responseData.cookies.keys()]).toEqual(['cookieTest1', 'cookieTest2'])
    })
})

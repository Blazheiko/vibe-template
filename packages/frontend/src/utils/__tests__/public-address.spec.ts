import { describe, expect, it } from 'vitest'

import router from '@/router'
import { isPublicAddress } from '../route-path'

// feat-284: App.vue decides by the route an address resolves to whether an anonymous visitor
// stays (meta.public) or goes to /login; this pins that table on the real routes.

describe('isPublicAddress', () => {
    it.each([
        '/',
        '/login',
        '/register',
        '/verify-email',
        '/reset-password',
        '/oauth/link/confirm',
        '/about',
        '/privacy-policy',
        '/terms',
        '/cookies',
        '/ai-policy',
    ])('%s is public', (path) => {
        expect(isPublicAddress(router, path)).toBe(true)
    })

    it.each(['/Reset-Password/', '/reset-password/', '/RESET-PASSWORD', '/reset%2Dpassword'])(
        '%s is the public reset page too (feat-211)',
        (path) => {
            expect(isPublicAddress(router, path)).toBe(true)
        },
    )

    it.each(['/account', '/support', '/notifications', '/admin', '/admin/users'])(
        '%s is private',
        (path) => {
            expect(isPublicAddress(router, path)).toBe(false)
        },
    )

    it('an unknown address is the public 404 page', () => {
        expect(router.resolve('/no-such-page').name).toBe('NotFound')
        expect(isPublicAddress(router, '/no-such-page/deeper')).toBe(true)
    })
})

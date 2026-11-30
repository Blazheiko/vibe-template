import { describe, expect, it } from 'vitest'

import { connectionIndicator, headerModel } from '@/utils/header-model'

// feat-295 (Р4, Р10): which header a page gets and what it shows.

const page = {
    hideHeader: false,
    admin: false,
    signedIn: true,
    recovery: false,
}

describe('headerModel (Р4)', () => {
    it('no header where the route hides it (/, /login)', () => {
        expect(headerModel({ ...page, hideHeader: true })).toBeNull()
        expect(headerModel({ ...page, hideHeader: true, signedIn: false })).toBeNull()
    })

    it('app: whoever is signed in, on any page outside the admin area, public pages included', () => {
        expect(headerModel(page)).toEqual({
            variant: 'app',
            back: true,
            nav: true,
            bell: true,
            connection: true,
            menu: true,
        })
    })

    it('admin: /admin/* for whoever is signed in; it leaves the admin area instead of Back', () => {
        expect(headerModel({ ...page, admin: true })).toEqual({
            variant: 'admin',
            back: false,
            nav: true,
            bell: true,
            connection: true,
            menu: true,
        })
    })

    it('public: an anonymous visitor gets Back or Home only', () => {
        expect(headerModel({ ...page, signedIn: false })).toEqual({
            variant: 'public',
            back: true,
            nav: false,
            bell: false,
            connection: false,
            menu: false,
        })
        expect(headerModel({ ...page, signedIn: false, admin: true })?.variant).toBe('public')
    })

    it('a recovery session: app without the navigation, the bell and the connection status', () => {
        expect(headerModel({ ...page, recovery: true })).toEqual({
            variant: 'app',
            back: true,
            nav: false,
            bell: false,
            connection: false,
            menu: true,
        })
    })
})

describe('connectionIndicator (Р10)', () => {
    it('nothing until the connection has opened once', () => {
        expect(connectionIndicator('CONNECTING', false)).toBeNull()
        expect(connectionIndicator('CLOSED', false)).toBeNull()
    })

    it('nothing while it is open', () => {
        expect(connectionIndicator('OPEN', true)).toBeNull()
    })

    it('after the first open: reconnecting or offline', () => {
        expect(connectionIndicator('CONNECTING', true)).toBe('reconnecting')
        expect(connectionIndicator('CLOSED', true)).toBe('offline')
    })
})

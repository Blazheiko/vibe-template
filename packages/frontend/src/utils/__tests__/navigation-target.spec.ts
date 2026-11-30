import { describe, expect, it } from 'vitest'

import { resolveBackTarget, SIGNED_IN_HOME } from '@/utils/navigation-target'

// feat-295 (Р6): where the header's Back button goes.

describe('SIGNED_IN_HOME', () => {
    it('is /account until the dashboard exists (feat-296)', () => {
        expect(SIGNED_IN_HOME).toBe('/account')
    })
})

describe('resolveBackTarget', () => {
    it('goes back to the previous page of the application', () => {
        expect(resolveBackTarget({ back: '/notifications', signedIn: true })).toEqual({
            kind: 'back',
        })
        expect(resolveBackTarget({ back: '/account?section=security', signedIn: true })).toEqual({
            kind: 'back',
        })
        expect(resolveBackTarget({ back: '/terms', signedIn: false })).toEqual({ kind: 'back' })
    })

    it('without a previous entry (opened from outside) replaces with the home of the visitor', () => {
        expect(resolveBackTarget({ back: null, signedIn: true })).toEqual({
            kind: 'replace',
            to: '/account',
        })
        expect(resolveBackTarget({ back: undefined, signedIn: false })).toEqual({
            kind: 'replace',
            to: '/',
        })
    })

    it('a previous entry that is not a path inside the application is not followed', () => {
        for (const back of ['//evil.example', '/\\evil.example', 'https://evil.example', 42, {}]) {
            expect(resolveBackTarget({ back, signedIn: true })).toEqual({
                kind: 'replace',
                to: '/account',
            })
        }
    })

    it('skips the sign-in pages for whoever is signed in', () => {
        for (const back of ['/', '/login', '/register', '/login?redirect=%2Fsupport', '/login#x']) {
            expect(resolveBackTarget({ back, signedIn: true })).toEqual({
                kind: 'replace',
                to: '/account',
            })
        }
    })

    it('an anonymous visitor may go back to the sign-in pages', () => {
        expect(resolveBackTarget({ back: '/login', signedIn: false })).toEqual({ kind: 'back' })
        expect(resolveBackTarget({ back: '/', signedIn: false })).toEqual({ kind: 'back' })
    })
})

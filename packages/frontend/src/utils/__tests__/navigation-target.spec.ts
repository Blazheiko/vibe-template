import { describe, expect, it } from 'vitest'

import {
    isSignInPage,
    recoveryGuardTarget,
    resolveBackTarget,
    resolveSignedInTarget,
    SIGNED_IN_HOME,
    signedInHome,
} from '@/utils/navigation-target'

// feat-295 (Р6): where the header's Back button goes. feat-296 (Р13): where a sign-in ends.

describe('SIGNED_IN_HOME', () => {
    it('is the dashboard (feat-296)', () => {
        expect(SIGNED_IN_HOME).toBe('/dashboard')
    })
})

// feat-306: the home of a session (the header's logo, App.vue's start of a recovery session),
// with no sign-in to resolve.
describe('signedInHome', () => {
    it('is the dashboard, or the account page for a recovery session', () => {
        expect(signedInHome(false)).toBe(SIGNED_IN_HOME)
        expect(signedInHome(true)).toBe(
            resolveSignedInTarget({
                redirectQuery: '/support',
                storedOAuthTarget: '/notifications',
                recovery: true,
                kind: 'start',
            }),
        )
        expect(signedInHome(true)).not.toBe(SIGNED_IN_HOME)
    })
})

// Р13, the matrix of the targets after a sign-in.
describe('resolveSignedInTarget', () => {
    const none = { redirectQuery: undefined, storedOAuthTarget: null, recovery: false }

    it('a form sign-in without ?redirect= ends on the dashboard', () => {
        expect(resolveSignedInTarget({ ...none, kind: 'form' })).toBe('/dashboard')
    })

    it('a form sign-in with a safe ?redirect= ends there', () => {
        expect(resolveSignedInTarget({ ...none, redirectQuery: '/support', kind: 'form' })).toBe(
            '/support',
        )
    })

    it('a form sign-in with an unsafe ?redirect= ends on the dashboard', () => {
        for (const redirectQuery of ['//evil.example', '/\\evil.example', 'https://evil.example']) {
            expect(resolveSignedInTarget({ ...none, redirectQuery, kind: 'form' })).toBe(
                '/dashboard',
            )
        }
    })

    it('a form sign-in ignores the OAuth target of an unfinished sign-in', () => {
        expect(
            resolveSignedInTarget({ ...none, storedOAuthTarget: '/notifications', kind: 'form' }),
        ).toBe('/dashboard')
    })

    // Review fix: a start with a session on a sign-in page and an OAuth return are one kind.
    it('a start (an OAuth return too): ?redirect=, the stored OAuth target, the dashboard', () => {
        const kind = 'start'
        expect(
            resolveSignedInTarget({
                ...none,
                redirectQuery: '/support',
                storedOAuthTarget: '/notifications',
                kind,
            }),
        ).toBe('/support')
        expect(
            resolveSignedInTarget({
                ...none,
                redirectQuery: '//evil.example',
                storedOAuthTarget: '/notifications',
                kind,
            }),
        ).toBe('/notifications')
        expect(resolveSignedInTarget({ ...none, kind })).toBe('/dashboard')
        expect(() =>
            resolveSignedInTarget({
                ...none,
                // @ts-expect-error -- 'oauth' is no kind of its own any more
                kind: 'oauth',
            }),
        ).not.toThrow()
    })

    it('the stored target is checked again: an unsafe one is not followed', () => {
        expect(
            resolveSignedInTarget({ ...none, storedOAuthTarget: '//evil.example', kind: 'start' }),
        ).toBe('/dashboard')
    })

    it('an OAuth link confirmation: the stored OAuth target, then the dashboard', () => {
        expect(
            resolveSignedInTarget({ ...none, storedOAuthTarget: '/support', kind: 'link' }),
        ).toBe('/support')
        expect(resolveSignedInTarget({ ...none, kind: 'link' })).toBe('/dashboard')
    })

    it.each(['form', 'start', 'link'] as const)(
        'a recovery session (%s) ends on the account page whatever ?redirect= says',
        (kind) => {
            expect(
                resolveSignedInTarget({
                    redirectQuery: '/support',
                    storedOAuthTarget: '/notifications',
                    recovery: true,
                    kind,
                }),
            ).toBe('/account')
        },
    )
})

// Р13: a recovery session may open only the account page among the protected routes.
describe('recoveryGuardTarget', () => {
    it('sends a recovery session from any other protected page to the account page', () => {
        for (const path of ['/dashboard', '/support', '/notifications', '/admin/users']) {
            expect(recoveryGuardTarget({ path, requiresAuth: true, recovery: true })).toBe(
                '/account',
            )
        }
    })

    it('leaves the account page, public pages and a full session alone', () => {
        expect(recoveryGuardTarget({ path: '/account', requiresAuth: true, recovery: true })).toBe(
            null,
        )
        expect(recoveryGuardTarget({ path: '/terms', requiresAuth: false, recovery: true })).toBe(
            null,
        )
        expect(
            recoveryGuardTarget({ path: '/dashboard', requiresAuth: true, recovery: false }),
        ).toBe(null)
    })

    // feat-306: the router matches /Account and /account/ as the account page.
    it('takes any spelling of the account page for it', () => {
        for (const path of ['/account/', '/Account', '/ACCOUNT//']) {
            expect(recoveryGuardTarget({ path, requiresAuth: true, recovery: true })).toBe(null)
        }
    })
})

describe('resolveBackTarget', () => {
    it('goes back to the previous page of the application', () => {
        expect(resolveBackTarget({ back: '/notifications', signedIn: true })).toEqual({
            kind: 'back',
        })
        expect(
            resolveBackTarget({ back: '/account?reason=mfa_required#security', signedIn: true }),
        ).toEqual({
            kind: 'back',
        })
        expect(resolveBackTarget({ back: '/terms', signedIn: false })).toEqual({ kind: 'back' })
    })

    it('without a previous entry (opened from outside) replaces with the home of the visitor', () => {
        expect(resolveBackTarget({ back: null, signedIn: true })).toEqual({
            kind: 'replace',
            to: '/dashboard',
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
                to: '/dashboard',
            })
        }
    })

    it('skips the sign-in pages for whoever is signed in', () => {
        for (const back of ['/', '/login', '/register', '/login?redirect=%2Fsupport', '/login#x']) {
            expect(resolveBackTarget({ back, signedIn: true })).toEqual({
                kind: 'replace',
                to: '/dashboard',
            })
        }
    })

    // feat-306: the router opens a sign-in page for any spelling of it (normalizeRoutePath).
    it('skips any spelling of the sign-in pages', () => {
        for (const back of ['/login/', '/Login', '/REGISTER/?x=1', '/%6Cogin']) {
            expect(resolveBackTarget({ back, signedIn: true })).toEqual({
                kind: 'replace',
                to: '/dashboard',
            })
        }
    })

    it('isSignInPage: the sign-in pages in any spelling, nothing else', () => {
        for (const path of ['/', '/login', '/Login/', '/register', '/Register//']) {
            expect(isSignInPage(path)).toBe(true)
        }
        for (const path of ['/dashboard', '/login-help', '/account']) {
            expect(isSignInPage(path)).toBe(false)
        }
    })

    it('an anonymous visitor may go back to the sign-in pages', () => {
        expect(resolveBackTarget({ back: '/login', signedIn: false })).toEqual({ kind: 'back' })
        expect(resolveBackTarget({ back: '/', signedIn: false })).toEqual({ kind: 'back' })
    })
})

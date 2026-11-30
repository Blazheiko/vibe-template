import type { Page } from '@playwright/test'

import { expect, test, type Api } from '../e2e/mock/support.js'

// feat-282 (T22): the key screens in light and dark, on a desktop and a phone, against faked
// answers (the mock fixture). See playwright.visual.config.ts for how and when to run it.

const USER = { id: '1', name: 'Jane', email: 'jane@example.com', role: 'admin' }

const ADMIN_USERS = (['admin', 'kb_editor', 'user', 'support_operator'] as const).map(
    (role, index) => ({
        id: String(index + 1),
        name: `User ${String(index + 1)}`,
        email: `user-${String(index + 1)}@example.com`,
        registeredAt: '2026-11-10T10:00:00.000Z',
        role,
        emailVerified: true,
    }),
)

const AUDIT_EVENT = {
    id: '1',
    occurredAt: '2026-11-20T10:00:00.000000Z',
    action: 'kb.article.updated',
    group: 'kb',
    actor: {
        kind: 'user',
        userId: '1',
        name: 'Jane',
        deleted: false,
        role: 'admin',
        proof: null,
        source: null,
    },
    target: { type: 'kb_article', id: '9' },
    targetUser: null,
    requestId: '0f8fad5b-d9cb-469f-a165-708677289501',
    changes: { title: { from: 'Before', to: 'After' } },
    metadata: null,
}

const VIEWPORTS = {
    desktop: { width: 1280, height: 800 },
    phone: { width: 390, height: 844 },
} as const

async function prepare(page: Page, api: Api, signedIn: boolean): Promise<void> {
    api.ignoreOtherRequests()
    api.setSession(signedIn ? USER : null)
    await api.answer('auth/sign-in-methods', 200, {
        status: 'success',
        hasPassword: true,
        methods: [],
    })
    await api.answer('notifications**', 200, {
        status: 'success',
        items: [],
        next: null,
        unreadCount: 0,
    })
    // feat-299: the sign-in modal shows its whole hierarchy (main, outlined, social).
    await api.answer('auth/oauth/providers', 200, {
        status: 'success',
        providers: ['google', 'github'],
    })
    // feat-301: a few users, so the admin list shows its rows and role badges.
    await api.answer('admin/users?*', 200, {
        status: 'success',
        items: ADMIN_USERS,
        total: ADMIN_USERS.length,
        nextCursor: null,
        hasMore: false,
    })
    await api.answer('admin/audit-events*', 200, {
        status: 'success',
        items: [AUDIT_EVENT],
        nextCursor: null,
    })
}

/** feat-303: the security card of the dashboard, with its two requests answered. */
async function securityCard(api: Api): Promise<void> {
    const session = (id: string, current: boolean) => ({
        id,
        current,
        browser: 'Firefox',
        os: 'Linux',
        deviceType: 'desktop',
        userAgent: 'Mozilla/5.0',
        ip: '203.0.113.7',
        method: 'password',
        provider: null,
        signedInAt: '2026-11-20T10:00:00.000Z',
        lastSeenAt: null,
        online: false,
    })
    await api.answer('account/sessions', 200, {
        status: 'success',
        current: session('aaaaaaaaaaaaaaaaaaaaaa', true),
        others: [session('bbbbbbbbbbbbbbbbbbbbbb', false)],
        nextCursor: null,
    })
    await api.answer('account/mfa', 200, {
        status: 'success',
        totp: { enabled: true, createdAt: '2026-11-01T10:00:00.000Z' },
        passkeys: 1,
        recoveryCodesRemaining: 8,
        recoveryContact: true,
        stepUpProofs: ['totp'],
        recovery: null,
        staffFactor: null,
    })
}

const SCREENS: {
    name: string
    path: string
    signedIn: boolean
    menu?: boolean
    setup?: (api: Api) => Promise<void>
}[] = [
    { name: 'login', path: '/login', signedIn: false },
    { name: 'register', path: '/register', signedIn: false },
    { name: 'home', path: '/', signedIn: false },
    { name: 'dashboard', path: '/dashboard', signedIn: true, setup: securityCard },
    { name: 'account', path: '/account', signedIn: true },
    { name: 'support', path: '/support', signedIn: true },
    { name: 'notifications', path: '/notifications', signedIn: true },
    { name: 'admin-users', path: '/admin/users', signedIn: true },
    { name: 'admin-audit', path: '/admin/audit-log', signedIn: true },
    { name: 'terms', path: '/terms', signedIn: false },
    { name: 'verify-email', path: '/verify-email', signedIn: false },
    { name: 'menu', path: '/notifications', signedIn: true, menu: true },
]

for (const scheme of ['light', 'dark'] as const) {
    for (const [device, viewport] of Object.entries(VIEWPORTS)) {
        test.describe(`${scheme}, ${device}`, () => {
            test.use({ colorScheme: scheme, viewport, locale: 'en-GB' })

            for (const screen of SCREENS) {
                test(screen.name, async ({ page, api }) => {
                    await prepare(page, api, screen.signedIn)
                    await screen.setup?.(api)
                    await page.goto(screen.path)
                    await page.waitForLoadState('networkidle')
                    if (screen.menu === true) {
                        await page.getByRole('button', { name: 'Open menu' }).click()
                    }
                    await expect(page).toHaveScreenshot(`${screen.name}-${scheme}-${device}.png`, {
                        fullPage: true,
                    })
                })
            }
        })
    }
}

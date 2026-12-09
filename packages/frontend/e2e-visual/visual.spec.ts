import type { Page } from '@playwright/test'

import { expect, sessionUser, test, type Api } from '../e2e/mock/support.js'

// feat-282 (T22): the key screens in light and dark, on a desktop and a phone, against faked
// answers (the mock fixture). See playwright.visual.config.ts for how and when to run it.

// Unverified: the baselines show the dashboard's email reminder.
const USER = sessionUser({
    id: '1',
    name: 'Jane',
    email: 'jane@example.com',
    role: 'admin',
    emailVerified: false,
})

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

// The knowledge base page and its form, whose buttons moved to UiButton.
const KB_ARTICLE = {
    id: 'kb1',
    title: 'Resetting a password',
    content: 'Open the sign-in page…',
    category: 'account',
    isActive: true,
    hasScreenshot: true,
    screenshotKey: null,
    embeddingIndexed: false,
    createdAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-20T10:00:00.000Z',
}

async function knowledgeBase(api: Api): Promise<void> {
    // Registered first, so the more specific answer below takes its path.
    await api.answer('admin/knowledge-base*', 200, { status: 'ok', data: [KB_ARTICLE], total: 1 })
    await api.answer('admin/knowledge-base/init-status', 200, { status: 'ok' })
}

const VIEWPORTS = {
    desktop: { width: 1280, height: 800 },
    phone: { width: 390, height: 844 },
} as const

async function prepare(api: Api, signedIn: boolean): Promise<void> {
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
    // The sign-in modal shows its whole hierarchy (main, outlined, social).
    await api.answer('auth/oauth/providers', 200, {
        status: 'success',
        providers: ['google', 'github'],
    })
    // A few users, so the admin list shows its rows and role badges.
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

/** The security card of the dashboard, with its two requests answered. */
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

const openMenu = (page: Page): Promise<void> =>
    page.getByRole('button', { name: 'Open menu' }).click()

/** The user's font size (14–20 px; 16 by default), saved before the app starts. */
const atFontSize =
    (size: number) =>
    async (page: Page): Promise<void> => {
        await page.addInitScript((value) => {
            localStorage.setItem('fontSize', value)
        }, String(size))
    }

const SCREENS: {
    name: string
    path: string
    signedIn: boolean
    setup?: (api: Api) => Promise<void>
    /** Runs before the page loads. */
    before?: (page: Page) => Promise<void>
    /** What to open on the page before the screenshot. */
    open?: (page: Page) => Promise<void>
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
    { name: 'menu', path: '/notifications', signedIn: true, open: openMenu },
    { name: 'admin-kb', path: '/admin/knowledge-base', signedIn: true, setup: knowledgeBase },
    {
        name: 'admin-kb-form',
        path: '/admin/knowledge-base',
        signedIn: true,
        setup: knowledgeBase,
        open: (page) => page.getByRole('button', { name: 'Edit', exact: true }).click(),
    },
    // The font size scales the components that used --app-font-scale (now rem).
    {
        name: 'menu-font-20',
        path: '/notifications',
        signedIn: true,
        before: atFontSize(20),
        open: openMenu,
    },
    { name: 'support-font-20', path: '/support', signedIn: true, before: atFontSize(20) },
]

for (const scheme of ['light', 'dark'] as const) {
    for (const [device, viewport] of Object.entries(VIEWPORTS)) {
        test.describe(`${scheme}, ${device}`, () => {
            test.use({ colorScheme: scheme, viewport, locale: 'en-GB' })

            for (const screen of SCREENS) {
                test(screen.name, async ({ page, api }) => {
                    await prepare(api, screen.signedIn)
                    await screen.setup?.(api)
                    await screen.before?.(page)
                    await page.goto(screen.path)
                    // eslint-disable-next-line playwright/no-networkidle -- the mock fixture answers every request at once, so idle means the screen has its data
                    await page.waitForLoadState('networkidle')
                    await screen.open?.(page)
                    await expect(page).toHaveScreenshot(`${screen.name}-${scheme}-${device}.png`, {
                        fullPage: true,
                    })
                })
            }
        })
    }
}

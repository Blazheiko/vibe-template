import type { Locator, Page } from '@playwright/test'

import { sessionUser, type Api } from './support.js'

// Shared steps of the install-app-*.spec.ts files (one file per browser: the browser
// is chosen per file with test.use, and the mock project is the one that runs e2e/mock/).

const USER = sessionUser({ id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' })

/** A signed-in page with the header and its menu, against faked answers. */
export async function signedInOnNotifications(page: Page, api: Api): Promise<void> {
    api.ignoreOtherRequests()
    api.setSession(USER)
    await api.answer('notifications**', 200, {
        status: 'success',
        items: [],
        nextCursor: null,
        unreadCount: 0,
    })
    await api.answer('notifications/unread-count', 200, { status: 'success', unreadCount: 0 })
    await page.goto('/notifications')
}

export const menuButton = (page: Page): Locator => page.getByRole('button', { name: 'Open menu' })
export const installItem = (page: Page): Locator =>
    page.getByRole('button', { name: 'Install App' })
export const installDialog = (page: Page): Locator =>
    page.getByRole('dialog', { name: /^Install / })

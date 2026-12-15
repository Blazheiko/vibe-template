import { expect, sessionUser, test } from './support.js'

// feat-283 (Р13 of docs/plan/passkeys-mfa-plan.md, useSessionLifecycle.ts): when the server
// keeps the session through every repeat of the sign-out (503 logout_retry), the menu says so
// instead of a blocking alert, and the user stays signed in; a later sign-out works.

const USER = sessionUser({ id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' })
const KEPT = {
    status: 'error',
    code: 'service_unavailable',
    message: 'Try again',
    reason: 'logout_retry',
}

test.use({ locale: 'en-GB' })

test('a sign-out the server kept: a status in the menu, then a retry that works', async ({
    page,
    api,
}) => {
    api.ignoreOtherRequests()
    api.setSession(USER)
    await api.answer('notifications**', 200, {
        status: 'success',
        items: [],
        nextCursor: null,
        unreadCount: 0,
    })
    await api.answer('auth/logout', 503, KEPT)
    await page.goto('/notifications')

    await page.getByRole('button', { name: 'Open menu' }).click()
    await page.getByRole('button', { name: 'Logout' }).click()

    const status = page.getByTestId('logout-kept')
    await expect(status).toHaveText('Signing out did not finish. Please try again in a moment.', {
        timeout: 10_000,
    })
    await expect(status).toHaveAttribute('role', 'status')
    await expect(page).toHaveURL(/\/notifications$/)
    // 1 + LOGOUT_RETRIES repeats.
    expect(api.callsTo('auth/logout')).toHaveLength(4)

    await api.answer('auth/logout', 200, { status: 'success' })
    api.setSession(null)
    await page.getByRole('button', { name: 'Logout' }).click()
    await expect(page).toHaveURL(/\/login/)
})

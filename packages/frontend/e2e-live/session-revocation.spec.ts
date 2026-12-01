import {
    createVerifiedAccount,
    expect,
    linkFromMail,
    loginInUi,
    newBrowser,
    session,
    test,
} from './support'
import type { Account } from './support'

// feat-069 (G3): a session is revoked in *another browser* — what a mock cannot show. Two
// browser contexts share nothing but the account. Backend, PostgreSQL, Redis and the mail sink
// are real (playwright.live.config.ts); CSRF enforcement is on.

const NEW_PASSWORD = 'live-e2e-new-pass-1'

async function twoBrowsersSignedIn(browser: Parameters<typeof newBrowser>[0], account: Account) {
    const a = await newBrowser(browser)
    const b = await newBrowser(browser)
    await loginInUi(a.page, account)
    await loginInUi(b.page, account)
    expect(await session(a.context.request).whoAmI()).toBe(account.email)
    expect(await session(b.context.request).whoAmI()).toBe(account.email)
    return { a, b }
}

async function canLogIn(
    browser: Parameters<typeof newBrowser>[0],
    email: string,
    password: string,
): Promise<boolean> {
    const { context } = await newBrowser(browser)
    try {
        const response = await session(context.request).post('/api/auth/login', {
            identifier: email,
            password,
        })
        return response.status() === 200
    } finally {
        await context.close()
    }
}

test('a password reset by mail signs the other browsers out', async ({ browser, sink }) => {
    const account = await createVerifiedAccount(browser, sink)
    const { a, b } = await twoBrowsersSignedIn(browser, account)

    // A third browser, nobody signed in, asks for the reset link and follows it.
    const c = await newBrowser(browser)
    await c.page.goto('/')
    await c.page.getByRole('button', { name: 'Sign In' }).first().click()
    await c.page.getByText('Forgot password?').click()
    await c.page.locator('#forgot-identifier').fill(account.email)
    await c.page.getByRole('button', { name: 'Send reset link' }).click()
    await expect(c.page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible()

    const link = await linkFromMail(sink, account.email, '/reset-password')
    await c.page.goto(link)
    await c.page.locator('#reset-password').fill(NEW_PASSWORD)
    await c.page.locator('#reset-password-confirm').fill(NEW_PASSWORD)
    await c.page.locator('button.reset-password-primary').click()
    await expect(c.page.getByRole('heading', { name: 'Password updated' })).toBeVisible()

    // Both earlier sessions are gone, in the API and in the page.
    expect(await session(a.context.request).whoAmI()).toBeNull()
    expect(await session(b.context.request).whoAmI()).toBeNull()
    await a.page.reload()
    await expect(a.page.getByText(account.email)).toHaveCount(0)
    await expect(a.page.getByRole('button', { name: 'Sign In' }).first()).toBeVisible()

    // The old password is dead, the new one works.
    expect(await canLogIn(browser, account.email, account.password)).toBe(false)
    expect(await canLogIn(browser, account.email, NEW_PASSWORD)).toBe(true)

    // The link is single-use.
    const again = await newBrowser(browser)
    await again.page.goto(link)
    await again.page.locator('#reset-password').fill('live-e2e-other-pass-1')
    await again.page.locator('#reset-password-confirm').fill('live-e2e-other-pass-1')
    await again.page.locator('button.reset-password-primary').click()
    await expect(again.page.getByRole('heading', { name: 'Password updated' })).toHaveCount(0)
    expect(await canLogIn(browser, account.email, 'live-e2e-other-pass-1')).toBe(false)
})

test('changing the password on the account page keeps this browser in and signs the other out', async ({
    browser,
    sink,
}) => {
    const account = await createVerifiedAccount(browser, sink)
    const { a, b } = await twoBrowsersSignedIn(browser, account)

    await a.page.goto('/account')
    await a.page.locator('input[name="new-password"]').fill(NEW_PASSWORD)
    await a.page.locator('input[name="confirm-password"]').fill(NEW_PASSWORD)
    await a.page.getByRole('button', { name: 'Update password' }).click()
    // feat-245: the sign-in a moment ago is the fresh password proof; no step-up dialog.
    await expect(a.page.getByText('Password updated')).toBeVisible()

    // This browser got a fresh session (a new cookie) and goes on; the other one is out.
    expect(await session(a.context.request).whoAmI()).toBe(account.email)
    expect(await session(b.context.request).whoAmI()).toBeNull()
    await b.page.reload()
    await expect(b.page.getByText(account.email)).toHaveCount(0)

    expect(await canLogIn(browser, account.email, account.password)).toBe(false)
    expect(await canLogIn(browser, account.email, NEW_PASSWORD)).toBe(true)
})

// feat-308: a request this browser sent with its old cookie while the change was in flight
// (the notification counter, a card of the page) is answered after the change. Its 401 used to
// set an anonymous cookie over the renewed one, and the browser was signed out. Here that request
// is held until the change has answered, so the race happens every run.
test('a request still in flight during the password change does not sign this browser out', async ({
    browser,
    sink,
}) => {
    const account = await createVerifiedAccount(browser, sink)
    const a = await newBrowser(browser)
    await loginInUi(a.page, account)
    await a.page.goto('/account')

    const STALE_PATH = '/api/notifications/unread-count'
    let releaseStale: () => void = () => undefined
    let staleCookie: string | undefined
    const staleAnswered = new Promise<number>((resolve) => {
        void a.page.route(`**${STALE_PATH}`, async (route) => {
            // Its headers as the browser sent them: with the cookie of the session being replaced.
            const headers = await route.request().allHeaders()
            staleCookie = headers.cookie
            await new Promise<void>((release) => {
                releaseStale = release
            })
            await a.page.unroute(`**${STALE_PATH}`)
            const response = await route.fetch({ headers })
            resolve(response.status())
            await route.fulfill({ response })
        })
    })
    await a.page.route('**/api/auth/change-password', async (route) => {
        // The other request leaves while the old cookie is still the browser's.
        const held = a.page.waitForRequest(`**${STALE_PATH}`)
        await a.page.evaluate((path) => {
            void fetch(path, { credentials: 'same-origin' })
        }, STALE_PATH)
        await held
        await route.continue()
    })
    const changed = a.page.waitForResponse('**/api/auth/change-password')

    await a.page.locator('input[name="new-password"]').fill(NEW_PASSWORD)
    await a.page.locator('input[name="confirm-password"]').fill(NEW_PASSWORD)
    await a.page.getByRole('button', { name: 'Update password' }).click()
    expect((await changed).status()).toBe(200)
    await expect(a.page.getByText('Password updated')).toBeVisible()

    // The held request carries the session cookie the change replaced, not the renewed one.
    const renewed = (await a.context.cookies()).find((c) => c.name.endsWith('uapi'))
    expect(renewed).toBeDefined()
    expect(staleCookie).toContain(`${renewed?.name ?? ''}=`)
    expect(staleCookie).not.toContain(renewed?.value ?? '')
    releaseStale()
    // The old session is revoked: the late request is refused ...
    expect(await staleAnswered).toBe(401)
    // ... and the browser is still signed in with the renewed session.
    expect(await session(a.context.request).whoAmI()).toBe(account.email)
    await a.page.reload()
    await expect(a.page.getByText(account.email).first()).toBeVisible()
})

// feat-308 (review of PR #970): a sign-out sent with the old cookie while the password change is
// in flight, answered after it, meets the revoked session. The renewed session must not stay
// signed in behind a page that shows /login: the sign-out goes again from it.
test('a sign-out sent during the password change ends the renewed session too', async ({
    browser,
    sink,
}) => {
    const account = await createVerifiedAccount(browser, sink)
    const a = await newBrowser(browser)
    await loginInUi(a.page, account)
    await a.page.goto('/account')

    const LOGOUT_PATH = '/api/auth/logout'
    let releaseFirst: () => void = () => undefined
    let logouts = 0
    await a.page.route(`**${LOGOUT_PATH}`, async (route) => {
        logouts += 1
        if (logouts > 1) {
            await route.continue()
            return
        }
        // The first sign-out as the browser sent it: from the session the change replaces.
        const headers = await route.request().allHeaders()
        await new Promise<void>((release) => {
            releaseFirst = release
        })
        await route.fulfill({ response: await route.fetch({ headers }) })
    })
    await a.page.route('**/api/auth/change-password', async (route) => {
        const held = a.page.waitForRequest(`**${LOGOUT_PATH}`)
        await a.page.locator('button.menu-button').click()
        await a.page.locator('button.logout-item').click()
        await held
        await route.continue()
    })
    const changed = a.page.waitForResponse('**/api/auth/change-password')

    await a.page.locator('input[name="new-password"]').fill(NEW_PASSWORD)
    await a.page.locator('input[name="confirm-password"]').fill(NEW_PASSWORD)
    await a.page.getByRole('button', { name: 'Update password' }).click()
    expect((await changed).status()).toBe(200)
    releaseFirst()

    await a.page.waitForURL('**/login')
    // No signed-in session is left behind in this browser.
    expect(await session(a.context.request).whoAmI()).toBeNull()
})

test('"log out everywhere" ends every session, this one included', async ({ browser, sink }) => {
    const account = await createVerifiedAccount(browser, sink)
    const { a, b } = await twoBrowsersSignedIn(browser, account)

    const response = await session(a.context.request).post('/api/auth/logout-all', {})
    expect(response.status()).toBe(200)

    expect(await session(a.context.request).whoAmI()).toBeNull()
    expect(await session(b.context.request).whoAmI()).toBeNull()
    await b.page.reload()
    await expect(b.page.getByText(account.email)).toHaveCount(0)

    // The account itself is untouched: the password still works.
    expect(await canLogIn(browser, account.email, account.password)).toBe(true)
})

/** What the page saw of one WebSocket of the other browser. */
interface SeenSocket {
    established: boolean
    closed: boolean
    sessionExpired: boolean
}

// Open: the server greeted it, and it has not closed since.
const isOpen = (socket: SeenSocket): boolean => socket.established && !socket.closed

// feat-195 (M-1): the other browser sends nothing but heartbeats, and a heartbeat is not checked
// against the session. Its open WebSocket used to stay subscribed after the session was revoked;
// now the server tells it the session expired and closes it.
test('"log out everywhere" closes the open WebSocket of the other browser', async ({
    browser,
    sink,
}) => {
    const account = await createVerifiedAccount(browser, sink)
    const a = await newBrowser(browser)
    const b = await newBrowser(browser)

    const sockets: SeenSocket[] = []
    b.page.on('websocket', (ws) => {
        const socket: SeenSocket = { established: false, closed: false, sessionExpired: false }
        sockets.push(socket)
        ws.on('framereceived', ({ payload }) => {
            const text = String(payload)
            if (text.includes('service:connection_established')) socket.established = true
            if (text.includes('session_expired')) socket.sessionExpired = true
        })
        ws.on('close', () => {
            socket.closed = true
        })
    })

    await loginInUi(a.page, account)
    await loginInUi(b.page, account)
    // The socket of the signed-in session is open (the server greeted it) and stays open on
    // its own. A socket that is still being opened when the session is revoked is closed too
    // (feat-209); this test is about one that is already open.
    await expect.poll(() => sockets.some(isOpen)).toBe(true)
    const open = sockets.filter(isOpen)

    const response = await session(a.context.request).post('/api/auth/logout-all', {})
    expect(response.status()).toBe(200)

    // No request from the other browser: the server closes its sockets by itself.
    await expect
        .poll(() => open.every((socket) => socket.closed && socket.sessionExpired), {
            timeout: 5000,
        })
        .toBe(true)
})

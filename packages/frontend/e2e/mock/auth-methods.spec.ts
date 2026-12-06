import { expect, loginModal, registerModal, test } from './support.js'
import type { Api } from './support.js'

// feat-351 (Р1): the sign-in page asks GET /auth/methods which phone capabilities the backend
// has, and the auth modals offer a phone only for those.

const methods = (api: Api, phonePasswordLogin: boolean, phoneSms: boolean, delayMs?: number) =>
    api.answer(
        'auth/methods',
        200,
        { status: 'success', phonePasswordLogin, phoneSms },
        delayMs === undefined ? {} : { delayMs },
    )

test.describe('a direct /register before the capabilities are known', () => {
    test('waits for a slow answer, then offers the phone', async ({ page, api }) => {
        await methods(api, true, true, 800)
        await page.goto('/register')
        const modal = registerModal(page)

        await expect(modal.getByTestId('register-loading')).toBeVisible()
        await expect(modal.locator('label[for="register-identifier"]')).toHaveText('Email or phone')
        await expect(modal.getByTestId('register-loading')).toHaveCount(0)
    })

    test('shows the email form when the answer is later than the wait', async ({ page, api }) => {
        await methods(api, true, true, 3000)
        await page.goto('/register')
        const modal = registerModal(page)

        await expect(modal.locator('label[for="register-identifier"]')).toHaveText('Email')
        await expect(modal.locator('#register-identifier')).toHaveAttribute('type', 'email')
    })
})

test.describe('without phone sign-in and SMS', () => {
    test('registration is by email only and the sign-in asks for an email', async ({
        page,
        api,
    }) => {
        await methods(api, false, false)
        await page.goto('/register')
        const register = registerModal(page)
        await expect(register.locator('label[for="register-identifier"]')).toHaveText('Email')
        await expect(register.locator('#register-identifier')).toHaveAttribute('type', 'email')

        await page.goto('/login')
        const login = loginModal(page)
        await expect(login.locator('label[for="login-identifier"]')).toHaveText('Email')
    })
})

test.describe('sign-in by number without SMS', () => {
    test('the sign-in takes a number, the reset by SMS is not offered', async ({ page, api }) => {
        await methods(api, true, false)
        await page.goto('/login')
        const login = loginModal(page)
        await expect(login.locator('label[for="login-identifier"]')).toHaveText('Email or phone')

        await login.locator('#login-identifier').fill('+380671234567')
        await login.getByRole('link', { name: 'Forgot password?' }).click()
        await expect(login.locator('label[for="forgot-identifier"]')).toHaveText('Email')
        await login.getByRole('button', { name: 'Send reset link' }).click()
        await expect(login.locator('#forgot-identifier-error')).toContainText(
            'Password recovery by phone is not available here',
        )
        expect(api.callsTo('auth/reset-phone/start')).toEqual([])
    })
})

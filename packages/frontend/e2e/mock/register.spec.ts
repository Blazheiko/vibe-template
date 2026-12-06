import {
    clickWhereItIs,
    expect,
    fieldError,
    formError,
    loginModal,
    openRegister,
    SIGNED_IN,
    test,
} from './support.js'
import type { Locator, Page } from '@playwright/test'
import type { Api } from './support.js'

// feat-069 (G2): the register modal on faked API answers. GET /auth/methods answers with SMS
// available (support.ts, feat-351). feat-352 (Р2): one form; what is typed in the identifier field
// decides between the email and the phone registration.

const STRICT_ANSWER = {
    status: 'success',
    message:
        'If the email can be used for registration, continue with the verification instructions sent to your inbox.',
}

async function fillEmailForm(
    modal: Locator,
    values: Partial<{
        name: string
        email: string
        password: string
        confirm: string
        terms: boolean
    }> = {},
): Promise<void> {
    const v = {
        name: 'Jane Doe',
        email: 'jane@example.com',
        password: 'correct-horse',
        confirm: 'correct-horse',
        terms: true,
        ...values,
    }
    await modal.locator('#register-name').fill(v.name)
    await modal.locator('#register-identifier').fill(v.email)
    await modal.locator('#register-password').fill(v.password)
    await modal.locator('#register-password-confirm').fill(v.confirm)
    if (v.terms) await acceptTerms(modal)
}

const openEmailForm = (page: Page): Promise<Locator> => openRegister(page)

// A user clicks the label, as most do (feat-299: the checkbox is native, no styled mark).
async function acceptTerms(modal: Locator): Promise<void> {
    await modal
        .locator('.checkbox-container', { hasText: 'I agree to the terms of service' })
        .click()
    await expect(modal.getByLabel('I agree to the terms of service')).toBeChecked()
}

const submit = (modal: Locator): Locator =>
    modal.getByRole('button', { name: 'Create Account', exact: true })

test.describe('register by e-mail', () => {
    test('the modal opens on the form, whose field takes an email or a phone', async ({ page }) => {
        const modal = await openRegister(page)
        await expect(modal.getByLabel('Email or phone')).toBeVisible()
        await expect(modal.getByRole('button', { name: /^Continue with/ })).toHaveCount(0)
        await modal.locator('#register-identifier').fill('jane@example.com')
        await expect(submit(modal)).toBeVisible()
        await modal.locator('#register-identifier').fill('+15551234567')
        await expect(modal.getByRole('button', { name: 'Send verification code' })).toBeVisible()
    })

    test('strict answer (verify first): the server text is shown in the form-error slot, no sign-in', async ({
        page,
        api,
    }) => {
        // Recorded as it is: a success message without a user is rendered as an error block.
        await api.answer('auth/register/email', 200, STRICT_ANSWER)
        const modal = await openEmailForm(page)
        await fillEmailForm(modal, { name: '  Jane Doe ', email: ' jane@example.com ' })
        await submit(modal).click()

        await expect(formError(modal)).toHaveText(STRICT_ANSWER.message)
        await expect(page).not.toHaveURL(/\/account/)
        // Name and e-mail are trimmed; the password is sent as typed.
        expect(api.callsTo('auth/register/email')).toEqual([
            {
                method: 'POST',
                path: '/api/auth/register/email',
                body: {
                    name: 'Jane Doe',
                    email: 'jane@example.com',
                    password: 'correct-horse',
                },
            },
        ])
    })

    test('non-strict answer (a user): signed in, the modal closes, the dashboard opens', async ({
        page,
        api,
    }) => {
        await api.answer('auth/register/email', 200, SIGNED_IN, {
            onRequest: () => {
                api.setSession(SIGNED_IN.user)
            },
        })
        api.ignoreOtherRequests()
        const modal = await openEmailForm(page)
        await fillEmailForm(modal)
        await submit(modal).click()

        await expect(page).toHaveURL(/\/dashboard$/)
        await expect(page.getByRole('dialog')).toHaveCount(0)
    })

    test('a refused registration shows the server message and keeps the form', async ({
        page,
        api,
    }) => {
        await api.answer('auth/register/email', 429, {
            status: 'error',
            code: 'rate_limited',
            message: 'Too many registration attempts. Please try again later.',
        })
        const modal = await openEmailForm(page)
        await fillEmailForm(modal)
        await submit(modal).click()

        await expect(formError(modal)).toHaveText(
            'Too many registration attempts. Please try again later.',
        )
        await expect(modal.locator('#register-identifier')).toHaveValue('jane@example.com')
        await expect(submit(modal)).toBeEnabled()
    })

    test('a 500 shows the server message', async ({ page, api }) => {
        await api.answer('auth/register/email', 500, {
            status: 'error',
            code: 'internal_error',
            message: 'Failed to create user',
        })
        const modal = await openEmailForm(page)
        await fillEmailForm(modal)
        await submit(modal).click()
        await expect(formError(modal)).toHaveText('Failed to create user')
    })

    test('a second click while the request is in flight sends nothing: one request', async ({
        page,
        api,
    }) => {
        await api.answer('auth/register/email', 200, STRICT_ANSWER, { delayMs: 600 })
        const modal = await openEmailForm(page)
        await fillEmailForm(modal)
        await submit(modal).click()
        await expect(submit(modal)).toBeDisabled()
        await clickWhereItIs(page, submit(modal))

        await expect(formError(modal)).toBeVisible()
        expect(api.callsTo('auth/register/email')).toHaveLength(1)
    })

    test.describe('client-side validation sends no request', () => {
        test('an empty form: every field and the terms', async ({ page, api }) => {
            const modal = await openEmailForm(page)
            await submit(modal).click()

            await expect(fieldError(modal, 'register-name')).toHaveText('Name is required')
            await expect(fieldError(modal, 'register-identifier')).toHaveText(
                'Email or phone is required',
            )
            await expect(fieldError(modal, 'register-password')).toHaveText('Password is required')
            await expect(
                modal.getByText('You must accept the terms of service to create an account'),
            ).toBeVisible()
            expect(api.calls).toEqual([])
        })

        test('e-mail format, password length, confirmation, terms', async ({ page, api }) => {
            const modal = await openEmailForm(page)
            await fillEmailForm(modal, {
                email: 'jane@example',
                password: '1234567',
                confirm: '12345678',
                terms: false,
            })
            await submit(modal).click()

            await expect(fieldError(modal, 'register-identifier')).toHaveText(
                'Enter a valid email address or phone number',
            )
            await expect(fieldError(modal, 'register-password')).toHaveText(
                'Password must be at least 8 characters long',
            )
            await expect(fieldError(modal, 'register-password-confirm')).toHaveText(
                'Passwords do not match',
            )
            await expect(
                modal.getByText('You must accept the terms of service to create an account'),
            ).toBeVisible()
            expect(api.calls).toEqual([])
        })

        // feat-075 (I): the form used to let a password longer than the server takes go out
        // and be refused there; it now says so before it sends anything. feat-208: the limit
        // is 128, so a password manager's long password fits.
        test('a password of 129 characters is refused on the client', async ({ page, api }) => {
            const modal = await openEmailForm(page)
            await fillEmailForm(modal, { password: 'p'.repeat(129), confirm: 'p'.repeat(129) })
            await submit(modal).click()

            await expect(fieldError(modal, 'register-password')).toHaveText(
                'Password must be at most 128 characters long',
            )
            expect(api.calls).toEqual([])
        })

        test('everything right except the terms', async ({ page, api }) => {
            const modal = await openEmailForm(page)
            await fillEmailForm(modal, { terms: false })
            await submit(modal).click()
            await expect(
                modal.getByText('You must accept the terms of service to create an account'),
            ).toBeVisible()
            expect(api.calls).toEqual([])
        })
    })
})

test.describe('register by phone', () => {
    const START = 'auth/register/phone/start'
    const CONFIRM = 'auth/register/phone/confirm'
    const COMPLETE = 'auth/register/phone/complete-profile'
    const STARTED = {
        status: 'success',
        challengeId: 'ch-1',
        expiresAt: '2030-01-01T00:10:00.000Z',
        resendAvailableAt: '2030-01-01T00:01:00.000Z',
    }
    const sendCode = (modal: Locator): Locator =>
        modal.getByRole('button', { name: 'Send verification code' })

    async function fillPhoneForm(modal: Locator, phone = '+15551234567'): Promise<void> {
        await modal.locator('#register-identifier').fill(phone)
        await modal.locator('#register-name').fill('Jane Doe')
        await modal.locator('#register-password').fill('correct-horse')
        await modal.locator('#register-password-confirm').fill('correct-horse')
        await acceptTerms(modal)
    }

    async function toConfirm(page: Page, api: Api) {
        await api.answer(START, 200, STARTED)
        const modal = await openRegister(page)
        await fillPhoneForm(modal, ' +15551234567 ')
        await sendCode(modal).click()
        await expect(modal.locator('#register-phone-code')).toBeVisible()
        return modal
    }

    test('start: the number goes out trimmed and the code is asked for', async ({ page, api }) => {
        await toConfirm(page, api)
        expect(api.callsTo(START)).toEqual([
            { method: 'POST', path: `/api/${START}`, body: { phone: '+15551234567' } },
        ])
    })

    test('a number without "+" gets the hint and sends nothing', async ({ page, api }) => {
        const modal = await openRegister(page)
        await fillPhoneForm(modal, '5551234567')
        await sendCode(modal).click()
        await expect(fieldError(modal, 'register-identifier')).toHaveText(
            'Enter the number in the international format, with + and the country code, for example +380…',
        )
        expect(api.calls).toEqual([])
    })

    test('start: a resend cooldown (429) shows the server message on the form', async ({
        page,
        api,
    }) => {
        await api.answer(START, 429, {
            status: 'error',
            code: 'rate_limited',
            reason: 'resend_cooldown_active',
            message:
                'A verification code was already sent recently. Please wait before requesting another one.',
        })
        const modal = await openRegister(page)
        await fillPhoneForm(modal)
        await sendCode(modal).click()

        await expect(formError(modal)).toHaveText(
            'A verification code was already sent recently. Please wait before requesting another one.',
        )
        await expect(modal.locator('#register-identifier')).toHaveValue('+15551234567')
    })

    test('confirm: a wrong code shows the server message at the field and keeps the step', async ({
        page,
        api,
    }) => {
        const modal = await toConfirm(page, api)
        await api.answer(CONFIRM, 400, {
            status: 'error',
            code: 'bad_request',
            message: 'Invalid verification code',
        })
        await modal.locator('#register-phone-code').fill('000000')
        await modal.getByRole('button', { name: 'Verify code' }).click()

        await expect(fieldError(modal, 'register-phone-code')).toHaveText(
            'Invalid verification code',
        )
        await expect(modal.locator('#register-phone-code')).toHaveValue('000000')
        expect(api.callsTo(COMPLETE)).toEqual([])
    })

    test('confirm: an empty code sends no request', async ({ page, api }) => {
        const modal = await toConfirm(page, api)
        await modal.getByRole('button', { name: 'Verify code' }).click()
        await expect(fieldError(modal, 'register-phone-code')).toHaveText(
            'Verification code is required',
        )
        expect(api.callsTo(CONFIRM)).toEqual([])
    })

    test('the whole path: the form, the code, signed in on the dashboard', async ({
        page,
        api,
    }) => {
        const modal = await toConfirm(page, api)
        await api.answer(CONFIRM, 200, { status: 'success' }, { delayMs: 300 })
        await api.answer(COMPLETE, 200, SIGNED_IN, {
            onRequest: () => {
                api.setSession(SIGNED_IN.user)
            },
        })
        api.ignoreOtherRequests()

        await modal.locator('#register-phone-code').fill(' 123456 ')
        await modal.getByRole('button', { name: 'Verify code' }).click()
        // A second click while the code is checked sends nothing.
        const busy = modal.getByRole('button', { name: 'Verifying code...' })
        await expect(busy).toBeDisabled()
        await clickWhereItIs(page, busy)

        await expect(page).toHaveURL(/\/dashboard$/)
        expect(api.callsTo(CONFIRM)).toEqual([
            {
                method: 'POST',
                path: `/api/${CONFIRM}`,
                body: { challengeId: 'ch-1', code: '123456' },
            },
        ])
        expect(api.callsTo(COMPLETE)[0]?.body).toEqual({
            challengeId: 'ch-1',
            name: 'Jane Doe',
            password: 'correct-horse',
        })
    })

    test('422 on complete: the error at the password; fixing it sends only complete', async ({
        page,
        api,
    }) => {
        const modal = await toConfirm(page, api)
        await api.answer(CONFIRM, 200, { status: 'success' })
        await api.answer(COMPLETE, 422, {
            status: 'error',
            code: 'validation_failed',
            message: 'Validation failed',
            details: {
                kind: 'validation',
                messages: ['password is too common'],
                issues: [{ path: 'password', message: 'password is too common' }],
            },
        })
        await modal.locator('#register-phone-code').fill('123456')
        await modal.getByRole('button', { name: 'Verify code' }).click()

        await expect(fieldError(modal, 'register-password')).toHaveText('password is too common')
        await expect(modal.locator('#register-identifier')).toHaveValue(' +15551234567 ')

        await api.answer(COMPLETE, 200, SIGNED_IN, {
            onRequest: () => {
                api.setSession(SIGNED_IN.user)
            },
        })
        api.ignoreOtherRequests()
        await modal.locator('#register-password').fill('a-much-better-one')
        await modal.locator('#register-password-confirm').fill('a-much-better-one')
        await sendCode(modal).click()

        await expect(page).toHaveURL(/\/dashboard$/)
        expect(api.callsTo(START)).toHaveLength(1)
        expect(api.callsTo(CONFIRM)).toHaveLength(1)
        expect(api.callsTo(COMPLETE)).toHaveLength(2)
        expect(api.callsTo(COMPLETE)[1]?.body).toEqual({
            challengeId: 'ch-1',
            name: 'Jane Doe',
            password: 'a-much-better-one',
        })
    })

    test('409 on complete: the sign-in opens with the number', async ({ page, api }) => {
        const modal = await toConfirm(page, api)
        await api.answer(CONFIRM, 200, { status: 'success' })
        await api.answer(COMPLETE, 409, {
            status: 'error',
            code: 'conflict',
            message: 'Phone already exist',
        })
        await modal.locator('#register-phone-code').fill('123456')
        await modal.getByRole('button', { name: 'Verify code' }).click()

        const login = loginModal(page)
        await expect(login.locator('#login-identifier')).toHaveValue('+15551234567')
        await expect(
            login.getByText('An account with this number already exists. Sign in.'),
        ).toBeVisible()
        await expect(page).toHaveURL(/\/login$/)
    })

    test('back from the code keeps the form; the same number asks for the code without a new SMS', async ({
        page,
        api,
    }) => {
        const modal = await toConfirm(page, api)
        await modal.getByText('Back').click()
        await expect(modal.locator('#register-identifier')).toHaveValue(' +15551234567 ')
        await expect(modal.locator('#register-name')).toHaveValue('Jane Doe')

        await sendCode(modal).click()
        await expect(modal.locator('#register-phone-code')).toBeVisible()
        expect(api.callsTo(START)).toHaveLength(1)
    })
})

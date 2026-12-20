import { adminContracts, authContracts, mfaContracts, passkeyContracts } from 'shared/contracts'
import type { CanonicalErrorResponse, MfaStatusResponse } from 'shared/responses'
import { mockContract, type Wire } from './mock-contract.js'
import { expect, sessionUser, test } from './support.js'
import type { Page } from '@playwright/test'

import { serveAccount } from './account-fakes.js'
import { anchorTop, topOf } from './scroll-helpers.js'

// feat-247 against faked answers: the admin area
// refuses a staff session for the staff MFA rule; the page leaves for the account's security
// section, which says what to do.

const ADMIN = sessionUser({ id: '1', name: 'Admin', email: 'admin@example.test', role: 'admin' })
const REFUSED = (reason: string): Wire<CanonicalErrorResponse> => ({
    status: 'error',
    code: 'forbidden',
    message: 'Access denied',
    reason,
})
const MFA_STATUS = (
    totp: boolean,
    staffFactor: 'any' | 'passkey' = 'any',
): Wire<MfaStatusResponse> => ({
    status: 'success',
    totp: { enabled: totp, createdAt: totp ? '2026-11-01T10:00:00.000Z' : null },
    passkeys: 0,
    recoveryCodesRemaining: totp ? 10 : 0,
    recoveryContact: true,
    stepUpProofs: totp ? ['password', 'totp'] : ['password'],
    recovery: null,
    staffFactor,
})

/**
 * The security section is reached by its fragment, so the router puts its top
 * right under the header (`--app-header-offset + --space-4`), whatever loads above it.
 */
const expectSecurityUnderHeader = async (page: Page): Promise<void> => {
    await expect(page.locator('#security')).toBeInViewport()
    const expected = await anchorTop(page)
    await expect
        .poll(async () => Math.abs((await topOf(page.locator('#security'))) - expected))
        .toBeLessThanOrEqual(2)
}

test.describe('the staff MFA rule in the admin area', () => {
    test.beforeEach(async ({ api }) => {
        api.setSession(ADMIN)
        await serveAccount(api)
        // MFA_STATUS has no passkey.
        await mockContract(api, passkeyContracts.list, { status: 'success', passkeys: [] })
        await mockContract(api, authContracts.signInMethods, {
            status: 'success',
            hasPassword: true,
            methods: [],
        })
        api.ignoreOtherRequests()
    })

    test('403 mfa_session_required: to the security section, sign in again from there', async ({
        page,
        api,
    }) => {
        await mockContract(api, adminContracts.users, REFUSED('mfa_session_required'), {
            status: 403,
            query: true,
        })
        await mockContract(api, mfaContracts.status, MFA_STATUS(true))

        await page.goto('/admin/users')

        await expect(page).toHaveURL(/\/account\?reason=mfa_session_required#security$/)
        const notice = page.getByTestId('staff-mfa-notice')
        await expect(notice).toContainText('recent sign-in with your second factor')
        await expect(notice.getByTestId('staff-mfa-sign-in')).toBeVisible()
        await expectSecurityUnderHeader(page)

        // Until a new sign-in the admin area leads straight back to the explanation.
        // An in-app navigation (no reload, which would start the app again).
        await page.evaluate(
            "window.history.pushState({}, '', '/admin/users'); " +
                "window.dispatchEvent(new PopStateEvent('popstate'))",
        )
        await expect(page).toHaveURL(/\/account\?reason=mfa_session_required#security$/)
        expect(api.callsTo('admin/users')).toHaveLength(1)
    })

    test('403 mfa_required: the section asks to set up a factor', async ({ page, api }) => {
        await mockContract(api, adminContracts.users, REFUSED('mfa_required'), {
            status: 403,
            query: true,
        })
        await mockContract(api, mfaContracts.status, MFA_STATUS(false))

        await page.goto('/admin/users')

        await expect(page).toHaveURL(/\/account\?reason=mfa_required#security$/)
        await expect(page.getByTestId('staff-mfa-notice')).toContainText(
            'Your role needs two-step sign-in',
        )
        await expect(page.getByTestId('mfa-setup-start')).toBeEnabled()
        await expectSecurityUnderHeader(page)
    })

    test('the address of the explanation opens at the security section', async ({ page, api }) => {
        await mockContract(api, mfaContracts.status, MFA_STATUS(false))

        await page.goto('/account?reason=mfa_required#security')

        await expect(page.getByTestId('staff-mfa-notice')).toContainText(
            'Your role needs two-step sign-in',
        )
        await expectSecurityUnderHeader(page)
    })

    // MFA_STAFF_FACTOR=passkey, a staff account with TOTP and no passkey.
    test('the passkey mode: a TOTP-only staff account is asked for a passkey', async ({
        page,
        api,
    }) => {
        await mockContract(api, adminContracts.users, REFUSED('mfa_required'), {
            status: 403,
            query: true,
        })
        await mockContract(api, mfaContracts.status, MFA_STATUS(true, 'passkey'))

        await page.goto('/admin/users')

        await expect(page).toHaveURL(/\/account\?reason=mfa_required#security$/)
        await expect(page.getByTestId('staff-mfa-notice')).toContainText(
            'opens the admin area only with a passkey',
        )
        await expect(page.getByTestId('staff-mfa-sign-in')).toHaveCount(0)
        await expectSecurityUnderHeader(page)
    })
})

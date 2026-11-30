import { devices } from '@playwright/test'

import { installItem, menuButton, signedInOnNotifications } from './install-app.js'
import { expect, test } from './support.js'

// feat-292: Firefox on the desktop has neither an install prompt nor Safari's menu: no item.

test.use({ ...devices['Desktop Firefox'], browserName: 'firefox', locale: 'en-GB' })

test('there is no item', async ({ page, api }) => {
    await signedInOnNotifications(page, api)
    await menuButton(page).click()
    await expect(page.getByRole('button', { name: 'Navigation' })).toBeVisible()
    await expect(installItem(page)).toHaveCount(0)
})

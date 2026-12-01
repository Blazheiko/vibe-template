import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { expect, test, type Page } from '@playwright/test'

import { CDN_URL } from '../playwright.csp.config.js'

/**
 * Runs twice (playwright.csp.config.ts): project `enforce` against a backend with
 * CSP_REPORT_ONLY=false and project `report-only` against one with CSP_REPORT_ONLY=true.
 */

interface Violation {
    effectiveDirective: string
    disposition: string
    blockedURI: string
}

declare global {
    interface Window {
        __cspViolations: Violation[]
        __inlineRan?: boolean
    }
}

const CSP = 'content-security-policy'
const CSP_REPORT_ONLY = 'content-security-policy-report-only'

// A controlled origin outside the policy that allows CORS: fetch results then depend only
// on CSP, never on CORS, DNS or TLS.
let probe: Server
let probeOrigin = ''

test.beforeAll(async () => {
    probe = createServer((_req, res) => {
        res.writeHead(200, { 'access-control-allow-origin': '*', 'content-type': 'text/plain' })
        res.end('probe-ok')
    })
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve))
    probeOrigin = `http://127.0.0.1:${(probe.address() as AddressInfo).port}`
})

test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        window.__cspViolations = []
        document.addEventListener('securitypolicyviolation', (event) => {
            window.__cspViolations.push({
                effectiveDirective: event.effectiveDirective,
                disposition: event.disposition,
                blockedURI: event.blockedURI,
            })
        })
    })
})

test.afterAll(async () => {
    await new Promise((resolve) => probe.close(resolve))
})

const violations = (page: Page) => page.evaluate(() => window.__cspViolations)

// `document.fonts.check` is true when no face matches at all, so it cannot tell Inter from the
// fallback. Load the Latin, Latin Extended (Polish) and Cyrillic faces and return the subsets that
// really loaded, by the first range of each face's unicode-range (styles.css).
const loadedInterSubsets = (page: Page) =>
    page.evaluate(async () => {
        await document.fonts.load('16px Inter', 'Aa')
        await document.fonts.load('16px Inter', 'Ąą')
        await document.fonts.load('16px Inter', 'Жж')
        return [...document.fonts]
            .filter((face) => face.family.replace(/["']/g, '') === 'Inter')
            .filter((face) => face.status === 'loaded')
            .map((face) => face.unicodeRange.split(',')[0]?.trim())
    })

const isReportOnly = () => test.info().project.name === 'report-only'
const expectedHeader = () => (isReportOnly() ? CSP_REPORT_ONLY : CSP)
const otherHeader = () => (isReportOnly() ? CSP : CSP_REPORT_ONLY)

/** The first unicode-range entries of the three Inter faces: Cyrillic, Latin Extended, Latin. */
const INTER_SUBSETS = ['U+301', 'U+100-2BA', 'U+0-FF']

test('the HTML document carries exactly the policy of the current mode', async ({ page }) => {
    const response = await page.goto('/')
    const headers = response?.headers() ?? {}

    expect(headers[expectedHeader()]).toContain("script-src 'self'")
    expect(headers[otherHeader()]).toBeUndefined()
})

test('registration, WebSocket and fonts work without violations', async ({ page }) => {
    test.setTimeout(60_000)
    const websocket = page.waitForEvent('websocket', { timeout: 15_000 })
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible()

    await page.getByRole('button', { name: 'Create Account' }).first().click()
    const modal = page.locator('.modal-overlay.show')
    await modal.getByRole('button', { name: /email/i }).click()

    const email = `csp-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`
    await modal.locator('#register-name').fill('CSP E2E')
    await modal.locator('#register-email').fill(email)
    await modal.locator('#register-password').fill('CspE2e-Password-123')
    await modal.locator('#register-password-confirm').fill('CspE2e-Password-123')
    // The checkbox input is visually hidden behind a custom control: click its label.
    await modal.locator('.checkbox-container').click()
    await expect(modal.locator('input[type="checkbox"]')).toBeChecked()
    await modal.locator('.auth-button', { hasText: 'Create Account' }).click()

    const ws = await websocket
    expect(ws.url()).toMatch(/^ws:\/\/localhost:\d+\//)
    // A created socket proves nothing until the handshake succeeds: wait for the app's own
    // heartbeat round trip (it sends `ping` every 10 s and the server answers `pong`).
    const pong = await ws.waitForEvent('framereceived', {
        predicate: (frame) => frame.payload === 'pong',
        timeout: 20_000,
    })
    expect(pong.payload).toBe('pong')
    expect(ws.isClosed()).toBe(false)
    // feat-302: Inter comes from the own origin (font-src 'self'), not from Google Fonts.
    expect(await loadedInterSubsets(page)).toEqual(expect.arrayContaining(INTER_SUBSETS))

    expect(await violations(page)).toEqual([])
})

test('the service worker registers and serves the shell offline', async ({ page, context }) => {
    await page.goto('/')
    await page.evaluate(async () => {
        await navigator.serviceWorker.ready
    })
    // Let the worker take control and populate its cache.
    await page.reload()
    await expect
        .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
        .toBe(true)

    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible()
    // feat-302: the font files are precached, so Inter still applies offline.
    expect(await loadedInterSubsets(page)).toEqual(expect.arrayContaining(INTER_SUBSETS))
    await context.setOffline(false)

    expect(await violations(page)).toEqual([])
})

test('an injected inline script is blocked (enforce) or only reported (report-only)', async ({
    page,
}) => {
    await page.goto('/')
    await page.evaluate(() => {
        const script = document.createElement('script')
        script.textContent = 'window.__inlineRan = true'
        document.body.appendChild(script)
    })

    const inlineViolation = async () =>
        (await violations(page)).find((item) => item.blockedURI === 'inline')
    await expect.poll(inlineViolation).toBeDefined()
    const violation = await inlineViolation()
    // For an inline element the effective directive is script-src-elem even when the
    // restriction comes from the script-src fallback (CSP3 "effective directive").
    expect(violation?.effectiveDirective).toBe('script-src-elem')
    expect(violation?.disposition).toBe(isReportOnly() ? 'report' : 'enforce')
    expect(await page.evaluate(() => window.__inlineRan === true)).toBe(isReportOnly())
})

test('fetch to an origin outside connect-src is blocked (enforce) or only reported', async ({
    page,
}) => {
    await page.goto('/')
    const result = await page.evaluate(async (url) => {
        try {
            const response = await fetch(url)
            return { ok: true, body: await response.text() }
        } catch (error) {
            return { ok: false, body: String(error) }
        }
    }, `${probeOrigin}/probe`)

    // enforce: the request never leaves the page; report-only: it goes through.
    expect(result.ok).toBe(isReportOnly())
    expect(result.body === 'probe-ok').toBe(isReportOnly())

    await expect.poll(async () => (await violations(page)).length).toBeGreaterThan(0)
    const violation = (await violations(page)).find((item) =>
        item.blockedURI.startsWith(probeOrigin),
    )
    expect(violation?.effectiveDirective).toBe('connect-src')
    expect(violation?.disposition).toBe(isReportOnly() ? 'report' : 'enforce')
})

const loadImage = (page: Page, src: string) =>
    page.evaluate(
        (url) =>
            new Promise<number>((resolve) => {
                const img = new Image()
                img.onload = () => {
                    resolve(img.naturalWidth)
                }
                img.onerror = () => {
                    resolve(0)
                }
                img.src = url
                document.body.appendChild(img)
            }),
        src,
    )

test('media from CDN_URL loads without violations', async ({ page }) => {
    await page.goto('/')
    // Same URL shape as avatars and support screenshots: CDN_URL + full object key.
    expect(await loadImage(page, `${CDN_URL}/app/uploads/knowledge-base/1/shot.png`)).toBe(1)
    expect(await violations(page)).toEqual([])
})

test('an image from an origin outside img-src is blocked (enforce) or only reported', async ({
    page,
}) => {
    await page.goto('/')
    // The probe answers text, so in report-only the load fails on decoding, not on CSP.
    await loadImage(page, `${probeOrigin}/image.png`)

    const imgViolation = async () =>
        (await violations(page)).find((item) => item.blockedURI.startsWith(probeOrigin))
    await expect.poll(imgViolation).toBeDefined()
    const violation = await imgViolation()
    expect(violation?.effectiveDirective).toBe('img-src')
    expect(violation?.disposition).toBe(isReportOnly() ? 'report' : 'enforce')
})

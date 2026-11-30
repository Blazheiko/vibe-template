import { expect, test } from './support.js'
import type { Page } from '@playwright/test'

// feat-297 (Р9): spacing and type are in rem, so the user's font size scales the whole scale,
// from the first frame (theme-boot.js sets the root font size before any module runs).

interface Measured {
    readonly root: number
    readonly space4: number
    readonly space12: number
    readonly text: number
    readonly heading: number
}

const measure = (page: Page): Promise<Measured> =>
    page.locator('html').evaluate((html) => {
        const doc = html.ownerDocument
        const style = (element: typeof html) => {
            const view = doc.defaultView
            if (view === null) throw new Error('no window')
            return view.getComputedStyle(element)
        }
        const probe = doc.createElement('div')
        doc.body.append(probe)
        const px = (css: string, property: 'paddingLeft' | 'fontSize'): number => {
            probe.setAttribute('style', css)
            return Number.parseFloat(style(probe)[property])
        }
        const result = {
            root: Number.parseFloat(style(html).fontSize),
            space4: px('padding-left: var(--space-4)', 'paddingLeft'),
            space12: px('padding-left: var(--space-12)', 'paddingLeft'),
            text: px('font-size: var(--font-size-base)', 'fontSize'),
            heading: px('font-size: var(--font-size-2xl)', 'fontSize'),
        }
        probe.remove()
        return result
    })

const at = async (page: Page, fontSize: number): Promise<Measured> => {
    await page.addInitScript((size) => {
        localStorage.setItem('fontSize', size)
    }, String(fontSize))
    await page.goto('/login')
    await expect(page.locator('html')).toHaveAttribute(
        'style',
        new RegExp(`font-size: ${String(fontSize)}px`),
    )
    return measure(page)
}

// 16 px at the default root: 4/8/…/48 and 12/…/28 times the user's size / 16.
test('a 14 px font size shrinks spacing and type', async ({ page }) => {
    expect(await at(page, 14)).toEqual({
        root: 14,
        space4: 14,
        space12: 42,
        text: 12.25,
        heading: 24.5,
    })
})

test('a 20 px font size grows spacing and type', async ({ page }) => {
    expect(await at(page, 20)).toEqual({
        root: 20,
        space4: 20,
        space12: 60,
        text: 17.5,
        heading: 35,
    })
})

import { describe, expect, it } from 'vitest'
import router from '@/router'
import en from '@/locales/en'
import pl from '@/locales/pl'
import uk from '@/locales/uk'
import { LEGAL_ITEMS, NAVIGATION_ITEMS } from '../menu-items'

// feat-312: the menu's links are data, so a misspelt address would only show as the 404 page.
const LINKS = [...NAVIGATION_ITEMS, ...LEGAL_ITEMS]

describe('menu items', () => {
    it.each(LINKS.map((link) => [link.path]))('%s is a page of the app', (path) => {
        const resolved = router.resolve(path)
        expect(resolved.name).toBeDefined()
        expect(resolved.name).not.toBe('NotFound')
    })

    const LOCALES = { en, uk, pl }
    it.each(
        (['en', 'uk', 'pl'] as const).flatMap((locale) =>
            LINKS.map((link) => [locale, link.labelKey] as const),
        ),
    )('in %s, %s has a text', (locale, labelKey) => {
        const key = labelKey.slice('menu.'.length) as keyof typeof en.menu
        expect(LOCALES[locale].menu[key]).toBeTruthy()
    })
})

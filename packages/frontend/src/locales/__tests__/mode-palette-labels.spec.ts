// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { COLOR_THEMES } from 'shared/enums'

import en from '../en'
import pl from '../pl'
import uk from '../uk'

/**
 * feat-294 (owner decision 10, GLOSSARY.md): the interface says "mode" (light / dark) and
 * "palette" (the accent colours), never "theme". The keys stay `theme`, `darkTheme`, … in code.
 */
const LABELS = {
    en: {
        menu: ['Light mode', 'Dark mode'],
        settings: ['Mode', 'Light', 'Dark', 'Dark mode', 'Palette'],
    },
    uk: {
        menu: ['Світлий режим', 'Темний режим'],
        settings: ['Режим', 'Світлий', 'Темний', 'Темний режим', 'Палітра'],
    },
    pl: {
        menu: ['Tryb jasny', 'Tryb ciemny'],
        settings: ['Tryb', 'Jasny', 'Ciemny', 'Tryb ciemny', 'Paleta'],
    },
} as const

// "тема" in any case form, but not "темний"; "theme"/"motyw" as words.
const THEME_WORD = /\btheme\b|\bmotyw\w*|(^|[^\p{L}])тем(а|и|і|у|ою)?([^\p{L}]|$)/iu

describe.each([
    ['en', en],
    ['uk', uk],
    ['pl', pl],
] as const)('mode and palette labels in %s', (name, messages) => {
    const { menu } = messages

    it('the menu toggle says light or dark mode', () => {
        expect([menu.lightTheme, menu.darkTheme]).toEqual(LABELS[name].menu)
    })

    it('the settings say mode and palette', () => {
        const values = messages.account.settings
        expect([
            values.theme,
            values.themeLight,
            values.themeDark,
            values.darkMode,
            values.palette,
        ]).toEqual(LABELS[name].settings)
    })

    it('no mode or palette label says "theme"', () => {
        const values = [
            menu.lightTheme,
            menu.darkTheme,
            ...Object.values(messages.account.settings),
            ...Object.values(messages.account.settings.paletteNames),
        ].filter((value): value is string => typeof value === 'string')
        expect(values.filter((value) => THEME_WORD.test(value))).toEqual([])
    })

    it('names every palette', () => {
        expect(Object.keys(messages.account.settings.paletteNames).sort()).toEqual(
            [...COLOR_THEMES].sort(),
        )
    })
})

describe('the "theme" word check', () => {
    it.each(['Dark Theme', 'Темна тема', 'Тема', 'Ciemny motyw', 'Motyw'])('catches %s', (text) => {
        expect(THEME_WORD.test(text)).toBe(true)
    })

    it.each(['Dark mode', 'Темний режим', 'Темна', 'Tryb ciemny', 'Palette'])(
        'lets %s through',
        (text) => {
            expect(THEME_WORD.test(text)).toBe(false)
        },
    )
})

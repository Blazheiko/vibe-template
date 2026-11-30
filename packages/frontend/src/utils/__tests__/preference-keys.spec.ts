import { afterEach, describe, expect, it } from 'vitest'

import { readSavedPreferences } from '../preference-keys'

// Review fix (feat-304): the store and /theme-boot.js choose the saved preferences the same way,
// because both call this one function: the cache of the account signed in last, else the
// device's own choice. Values come as stored; each reader keeps the ones it knows.

afterEach(() => {
    localStorage.clear()
})

describe('readSavedPreferences', () => {
    it('nothing saved: the device, nothing chosen', () => {
        expect(readSavedPreferences()).toEqual({
            owner: null,
            values: { theme: null, colorTheme: null, fontSize: null },
        })
    })

    it('the device: the font size as a number', () => {
        localStorage.setItem('theme', 'dark')
        localStorage.setItem('colorTheme', 'mint')
        localStorage.setItem('fontSize', '18')
        expect(readSavedPreferences()).toEqual({
            owner: null,
            values: { theme: 'dark', colorTheme: 'mint', fontSize: 18 },
        })
    })

    it('the cache of the account signed in last wins over the device', () => {
        localStorage.setItem('theme', 'dark')
        localStorage.setItem('prefs:current', '7')
        localStorage.setItem('prefs:7', JSON.stringify({ theme: 'light', fontSize: 16 }))
        expect(readSavedPreferences()).toEqual({
            owner: '7',
            values: { theme: 'light', fontSize: 16 },
        })
    })

    it('a cache that is not JSON falls back to the device; one that is not an object is empty', () => {
        localStorage.setItem('theme', 'dark')
        localStorage.setItem('prefs:current', '7')
        localStorage.setItem('prefs:7', '{oops')
        expect(readSavedPreferences().owner).toBeNull()
        expect(readSavedPreferences().values.theme).toBe('dark')

        localStorage.setItem('prefs:7', '42')
        expect(readSavedPreferences()).toEqual({ owner: '7', values: {} })
    })

    it('a pointer without a cache falls back to the device', () => {
        localStorage.setItem('prefs:current', '7')
        expect(readSavedPreferences().owner).toBeNull()
    })
})

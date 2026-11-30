import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import UiIcon, { UI_ICON_NAMES } from '../UiIcon.vue'

// feat-295 (Р7): one set of stroke icons.

describe('UiIcon', () => {
    it('is a 24×24 stroke icon in currentColor, hidden from assistive technology', () => {
        const svg = mount(UiIcon, { props: { name: 'chevron-left' } }).get('svg')
        expect(svg.attributes('viewBox')).toBe('0 0 24 24')
        expect(svg.attributes('width')).toBe('24')
        expect(svg.attributes('height')).toBe('24')
        expect(svg.attributes('fill')).toBe('none')
        expect(svg.attributes('stroke')).toBe('currentColor')
        expect(svg.attributes('stroke-width')).toBe('1.75')
        expect(svg.attributes('aria-hidden')).toBe('true')
        expect(svg.attributes('focusable')).toBe('false')
        expect(svg.findAll('path, circle, polyline, line').length).toBeGreaterThan(0)
    })

    it('takes a size', () => {
        const svg = mount(UiIcon, { props: { name: 'menu', size: 18 } }).get('svg')
        expect(svg.attributes('width')).toBe('18')
        expect(svg.attributes('height')).toBe('18')
        expect(svg.attributes('viewBox')).toBe('0 0 24 24')
    })

    it('a labelled icon is an image with that name', () => {
        const svg = mount(UiIcon, { props: { name: 'bell', label: 'Notifications' } }).get('svg')
        expect(svg.attributes('role')).toBe('img')
        expect(svg.attributes('aria-label')).toBe('Notifications')
        expect(svg.attributes('aria-hidden')).toBeUndefined()
    })

    it('every icon of the set draws something', () => {
        for (const name of UI_ICON_NAMES) {
            const svg = mount(UiIcon, { props: { name } }).get('svg')
            expect(svg.findAll('path').length).toBeGreaterThan(0)
        }
    })
})

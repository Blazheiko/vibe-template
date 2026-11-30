import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import UiButton from '../UiButton.vue'

// feat-286: the button of the forms.

describe('UiButton', () => {
    it('is type="button" by default, so it never submits a form by accident', () => {
        const wrapper = mount(UiButton, { slots: { default: 'Save' } })
        expect(wrapper.attributes('type')).toBe('button')
        expect(wrapper.classes()).toEqual(['ui-button', 'ui-button--secondary', 'ui-button--md'])
        expect(wrapper.text()).toBe('Save')
    })

    it('submits when asked, in the primary look', () => {
        const wrapper = mount(UiButton, { props: { type: 'submit', variant: 'primary' } })
        expect(wrapper.attributes('type')).toBe('submit')
        expect(wrapper.classes()).toContain('ui-button--primary')
    })

    it('loading disables it and says so; attributes and listeners pass through', async () => {
        let clicks = 0
        const wrapper = mount(UiButton, {
            props: { loading: true },
            attrs: { 'data-testid': 'b', onClick: () => (clicks += 1) },
        })
        expect(wrapper.attributes()).toHaveProperty('disabled')
        expect(wrapper.attributes('aria-busy')).toBe('true')
        expect(wrapper.attributes('data-testid')).toBe('b')
        await wrapper.setProps({ loading: false })
        await wrapper.trigger('click')
        expect(clicks).toBe(1)
    })

    // feat-291: the destructive look, used by UiConfirmDialog.
    it('has a danger look', () => {
        const wrapper = mount(UiButton, { props: { variant: 'danger' } })
        expect(wrapper.classes()).toContain('ui-button--danger')
    })

    // feat-297 (Р9): sizes sm/md/lg (md unless asked) and a ghost look.
    it.each(['sm', 'lg'] as const)('takes the %s size', (size) => {
        const wrapper = mount(UiButton, { props: { size } })
        expect(wrapper.classes()).toContain(`ui-button--${size}`)
        expect(wrapper.classes()).not.toContain('ui-button--md')
    })

    it('has a ghost look', () => {
        const wrapper = mount(UiButton, { props: { variant: 'ghost', size: 'sm' } })
        expect(wrapper.classes()).toEqual(['ui-button', 'ui-button--ghost', 'ui-button--sm'])
    })
})

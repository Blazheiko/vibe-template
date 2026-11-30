import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import UiSelect from '../UiSelect.vue'

// feat-298 (Р9): a select drawn as UiInput, with the chevron of the icon set.

const OPTIONS = '<option value="">Any</option><option value="uk">Українська</option>'

describe('UiSelect', () => {
    it('passes attributes to the <select> and keeps its class on the frame', () => {
        const wrapper = mount(UiSelect, {
            props: { modelValue: 'uk' },
            attrs: { name: 'locale', id: 'locale', 'data-testid': 's', class: 'wide' },
            slots: { default: OPTIONS },
        })
        expect(wrapper.classes()).toContain('ui-select')
        expect(wrapper.classes()).toContain('wide')
        const select = wrapper.get('select')
        expect(select.attributes()).toMatchObject({
            name: 'locale',
            id: 'locale',
            'data-testid': 's',
        })
        expect((select.element as HTMLSelectElement).value).toBe('uk')
        expect(wrapper.get('svg').attributes('aria-hidden')).toBe('true')
    })

    it('updates its v-model and passes the change listener on', async () => {
        let changes = 0
        const wrapper = mount(UiSelect, {
            props: { modelValue: '' },
            attrs: { onChange: () => (changes += 1) },
            slots: { default: OPTIONS },
        })
        await wrapper.get('select').setValue('uk')
        expect(wrapper.emitted('update:modelValue')).toEqual([['uk']])
        expect(changes).toBe(1)
    })

    it('says it is invalid only when it is', async () => {
        const wrapper = mount(UiSelect, { slots: { default: OPTIONS } })
        expect(wrapper.get('select').attributes('aria-invalid')).toBeUndefined()
        await wrapper.setProps({ invalid: true })
        expect(wrapper.get('select').attributes('aria-invalid')).toBe('true')
    })
})

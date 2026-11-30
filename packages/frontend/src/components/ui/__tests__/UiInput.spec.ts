import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import UiInput from '../UiInput.vue'

// feat-298 (Р9, story 58): a text field with a neutral background and an accent focus.

describe('UiInput', () => {
    it('is the <input> itself: attributes and listeners reach it', async () => {
        let inputs = 0
        const wrapper = mount(UiInput, {
            props: { modelValue: 'Ann' },
            attrs: {
                type: 'email',
                name: 'email',
                autocomplete: 'email',
                'data-testid': 'f',
                onInput: () => (inputs += 1),
            },
        })
        const input = wrapper.element as HTMLInputElement
        expect(input.tagName).toBe('INPUT')
        expect(wrapper.classes()).toEqual(['ui-input'])
        expect(input.value).toBe('Ann')
        expect(wrapper.attributes()).toMatchObject({
            type: 'email',
            name: 'email',
            'data-testid': 'f',
        })
        await wrapper.get('input').setValue('Bob')
        expect(inputs).toBe(1)
    })

    it('updates its v-model as the user types', async () => {
        const wrapper = mount(UiInput, { props: { modelValue: '' } })
        await wrapper.get('input').setValue('Bob')
        expect(wrapper.emitted('update:modelValue')).toEqual([['Bob']])
    })

    it('is a text field unless told otherwise', () => {
        expect(mount(UiInput).attributes('type')).toBe('text')
    })

    it('says it is invalid only when it is', async () => {
        const wrapper = mount(UiInput, { props: { invalid: false } })
        expect(wrapper.attributes('aria-invalid')).toBeUndefined()
        await wrapper.setProps({ invalid: true })
        expect(wrapper.attributes('aria-invalid')).toBe('true')
        expect(wrapper.classes()).toContain('ui-input--invalid')
    })
})

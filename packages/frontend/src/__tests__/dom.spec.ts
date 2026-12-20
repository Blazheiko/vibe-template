import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { describe, expect, it } from 'vitest'

import { buttonByText } from './dom'

const Buttons = defineComponent({
    render: () =>
        h('div', [h('button', { disabled: true }, ' Save '), h('button', 'Resetting...')]),
})

describe('buttonByText', () => {
    it('finds a button by its whole trimmed text or by a pattern', () => {
        const wrapper = mount(Buttons)
        expect(buttonByText(wrapper, 'Save').attributes('disabled')).toBeDefined()
        expect(buttonByText(wrapper, /^(Reset|Resetting)/).text()).toBe('Resetting...')
    })

    it('fails with the texts of the buttons there are instead of finding nothing', () => {
        const wrapper = mount(Buttons)
        expect(() => buttonByText(wrapper, 'Sav')).toThrow(
            'no button Sav; the buttons are: "Save", "Resetting..."',
        )
    })
})

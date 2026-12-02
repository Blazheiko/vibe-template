import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import MenuGroup from '../MenuGroup.vue'
import { at } from '../../../__tests__/at'

// feat-311: one section of the app menu's accordion, controlled by the menu.
const mountGroup = (open: boolean) =>
    mount(MenuGroup, {
        props: { open, label: 'Legal', icon: 'M0 0h24v24H0z' },
        slots: { default: '<button type="button" class="menu-item">Terms</button>' },
    })

describe('MenuGroup', () => {
    it('an open section is expanded and not inert', () => {
        const wrapper = mountGroup(true)
        expect(wrapper.get('.group-header').attributes('aria-expanded')).toBe('true')
        expect(wrapper.get('.group-items').classes()).toContain('expanded')
        expect(wrapper.get('.group-items').attributes('inert')).toBe('false')
        expect(wrapper.get('.chevron').classes()).toContain('open')
    })

    it('a closed section is collapsed and inert, so Tab skips its items', () => {
        const wrapper = mountGroup(false)
        expect(wrapper.get('.group-header').attributes('aria-expanded')).toBe('false')
        expect(wrapper.get('.group-items').classes()).not.toContain('expanded')
        expect(wrapper.get('.group-items').attributes('inert')).toBe('true')
        expect(wrapper.get('.chevron').classes()).not.toContain('open')
    })

    it('the header controls the items by id, unique per section', () => {
        const wrapper = mount(
            defineComponent(() => () => [
                h(MenuGroup, { open: true, label: 'A', icon: 'M0 0' }),
                h(MenuGroup, { open: false, label: 'B', icon: 'M0 0' }),
            ]),
        )
        const headers = wrapper.findAll('.group-header')
        const items = wrapper.findAll('.group-items')
        expect(at(headers, 0).attributes('aria-controls')).toBe(at(items, 0).attributes('id'))
        expect(at(headers, 1).attributes('aria-controls')).toBe(at(items, 1).attributes('id'))
        expect(at(items, 0).attributes('id')).not.toBe(at(items, 1).attributes('id'))
    })

    it('shows the label and the icon, and renders the items from the slot', () => {
        const wrapper = mountGroup(true)
        expect(wrapper.get('.group-header').text()).toBe('Legal')
        expect(wrapper.get('.group-header-left path').attributes('d')).toBe('M0 0h24v24H0z')
        expect(wrapper.get('.group-items-inner .menu-item').text()).toBe('Terms')
    })

    it('a click on the header reports a toggle and does not reach the menu around it', async () => {
        const outerClicks = ref(0)
        const toggles = ref(0)
        const wrapper = mount(
            defineComponent(
                () => () =>
                    h('div', { onClick: () => outerClicks.value++ }, [
                        h(MenuGroup, {
                            open: false,
                            label: 'Legal',
                            icon: 'M0 0',
                            onToggle: () => toggles.value++,
                        }),
                    ]),
            ),
        )
        await wrapper.get('.group-header').trigger('click')
        expect(toggles.value).toBe(1)
        expect(outerClicks.value).toBe(0)
    })

    it('does not open itself: the menu decides', async () => {
        const wrapper = mountGroup(false)
        await wrapper.get('.group-header').trigger('click')
        expect(wrapper.emitted('toggle')).toHaveLength(1)
        expect(wrapper.get('.group-header').attributes('aria-expanded')).toBe('false')
    })
})

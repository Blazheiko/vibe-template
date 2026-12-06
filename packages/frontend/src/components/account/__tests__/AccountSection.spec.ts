import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AccountSection from '../AccountSection.vue'
import { forgetHeights } from '../section-heights'

// feat-350: a busy section keeps the height it had when the page was last left at the same
// width, so Back to /account lands at the saved coordinate (no scroll anchoring drift).

/** jsdom lays nothing out: the box of every section is this one. */
const layout = (width: number, height: number) =>
    vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockReturnValue({ width, height } as DOMRect)

const render = (busy: boolean) =>
    mount(AccountSection, {
        props: { id: 'sessions', title: 'Sessions', busy },
        attachTo: document.body,
    })

afterEach(() => {
    vi.restoreAllMocks()
    forgetHeights()
})

describe('AccountSection busy', () => {
    it('reserves the height the loaded section had when the page was left', async () => {
        layout(800, 516)
        render(false).unmount()

        layout(800, 131)
        const wrapper = render(true)
        await wrapper.vm.$nextTick()
        const section = wrapper.get('section')
        expect(section.attributes('style')).toContain('min-height: 516px')
        expect(section.attributes('aria-busy')).toBe('true')

        await wrapper.setProps({ busy: false })
        expect(section.attributes('style')).toBeUndefined()
        expect(section.attributes('aria-busy')).toBeUndefined()
        wrapper.unmount()
    })

    it('reserves nothing on the first visit, at another width, or for a busy section left', async () => {
        layout(800, 131)
        let wrapper = render(true)
        await wrapper.vm.$nextTick()
        expect(wrapper.get('section').attributes('style')).toBeUndefined()
        // Left while still busy: its loading height is not remembered.
        wrapper.unmount()
        wrapper = render(true)
        await wrapper.vm.$nextTick()
        expect(wrapper.get('section').attributes('style')).toBeUndefined()
        wrapper.unmount()

        layout(800, 516)
        render(false).unmount()
        layout(375, 131)
        wrapper = render(true)
        await wrapper.vm.$nextTick()
        expect(wrapper.get('section').attributes('style')).toBeUndefined()
        wrapper.unmount()
    })
})

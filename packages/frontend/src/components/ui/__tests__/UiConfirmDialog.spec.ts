import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'

import ConfirmDialog from '../UiConfirmDialog.vue'

// `busy` while the confirmed action runs, and the look of the confirm button.

const props = { title: 'Delete?', text: 'It goes.', confirmLabel: 'Delete', cancelLabel: 'Cancel' }
const mounted: { unmount: () => void }[] = []

const pressEscape = async (): Promise<void> => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
}

function open(extra: Record<string, unknown> = {}) {
    const wrapper = mount(ConfirmDialog, {
        props: { ...props, ...extra },
        // The modal overlay is teleported to <body>; kept in the wrapper here.
        global: { stubs: { teleport: true } },
        attachTo: document.body,
    })
    mounted.push(wrapper)
    return wrapper
}

describe('ConfirmDialog', () => {
    afterEach(() => {
        while (mounted.length > 0) mounted.pop()?.unmount()
    })

    it('without busy: Escape and the backdrop cancel, as before; danger is the default look', async () => {
        const wrapper = open()
        expect(wrapper.get('[data-testid="confirm-accept"]').classes()).toContain(
            'ui-button--danger',
        )
        await pressEscape()
        await wrapper.get('.ui-modal-overlay').trigger('click')
        expect(wrapper.emitted('cancel')).toHaveLength(2)
    })

    it('busy: both buttons are off, Escape and the backdrop do nothing', async () => {
        const wrapper = open({ busy: true })
        expect(wrapper.get('[data-testid="confirm-accept"]').attributes()).toHaveProperty(
            'disabled',
        )
        expect(wrapper.get('[data-testid="confirm-cancel"]').attributes()).toHaveProperty(
            'disabled',
        )
        expect(wrapper.get('[role="alertdialog"]').attributes('aria-busy')).toBe('true')
        // The confirm button is the one loading.
        expect(wrapper.get('[data-testid="confirm-accept"]').attributes('aria-busy')).toBe('true')
        await pressEscape()
        await wrapper.get('.ui-modal-overlay').trigger('click')
        expect(wrapper.emitted('cancel')).toBeUndefined()
    })

    it('variant primary changes the confirm button', () => {
        const wrapper = open({ variant: 'primary' })
        const accept = wrapper.get('[data-testid="confirm-accept"]')
        expect(accept.classes()).toContain('ui-button--primary')
        expect(accept.classes()).not.toContain('ui-button--danger')
    })

    it('shows an action error while keeping the confirmation open', () => {
        const wrapper = open({ error: 'Could not delete' })
        expect(wrapper.get('[role="alert"]').text()).toBe('Could not delete')
    })
})

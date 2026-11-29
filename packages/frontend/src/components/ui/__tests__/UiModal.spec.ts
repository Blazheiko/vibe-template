import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, h, ref } from 'vue'

import UiModal from '../UiModal.vue'

// feat-285: the shared frame of the modals. The keyboard itself is useModalDialog's (its spec).

const mounted: { unmount: () => void }[] = []
const pressEscape = async (): Promise<void> => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
}

function open(
    props: Record<string, unknown> = {},
    slots: Record<string, (scope: { titleId: string }) => unknown> = {},
) {
    const wrapper = mount(UiModal, {
        props: { title: 'Settings', ...props },
        slots: { default: () => h('button', { type: 'button' }, 'Inside'), ...slots },
        attachTo: document.body,
    })
    mounted.push(wrapper)
    return wrapper
}

describe('UiModal', () => {
    afterEach(() => {
        while (mounted.length > 0) mounted.pop()?.unmount()
    })

    it('is a modal dialog named by its title, described when asked', () => {
        const wrapper = open({ describedBy: 'help-text', testid: 'settings' })
        const panel = wrapper.get('[data-testid="settings"]')
        expect(panel.attributes('role')).toBe('dialog')
        expect(panel.attributes('aria-modal')).toBe('true')
        expect(panel.attributes('aria-describedby')).toBe('help-text')
        const titleId = panel.attributes('aria-labelledby') ?? ''
        expect(document.getElementById(titleId)?.textContent).toBe('Settings')
    })

    it('an alertdialog of a given size', () => {
        const wrapper = open({ role: 'alertdialog', size: 'lg' })
        const panel = wrapper.get('[role="alertdialog"]')
        expect(panel.classes()).toContain('ui-modal-lg')
    })

    it('Escape and the backdrop close it; not when it is not dismissible or busy', async () => {
        const closing = open()
        await pressEscape()
        await closing.get('.ui-modal-overlay').trigger('click')
        expect(closing.emitted('close')).toHaveLength(2)
        closing.unmount()
        mounted.pop()

        for (const props of [{ dismissible: false }, { busy: true }]) {
            const kept = open(props)
            await pressEscape()
            await kept.get('.ui-modal-overlay').trigger('click')
            expect(kept.emitted('close')).toBeUndefined()
            kept.unmount()
            mounted.pop()
        }
    })

    it('a header slot keeps the dialog named through the id it is given', () => {
        const wrapper = open(
            {},
            {
                header: ({ titleId }: { titleId: string }) =>
                    h('h2', { id: titleId }, 'Own header'),
            },
        )
        const panel = wrapper.get('[role="dialog"]')
        expect(
            document.getElementById(panel.attributes('aria-labelledby') ?? '')?.textContent,
        ).toBe('Own header')
    })

    it('returns the focus to what had it before it opened', async () => {
        const Host = defineComponent({
            setup() {
                const shown = ref(false)
                return () =>
                    h('div', [
                        h('button', { id: 'opener', onClick: () => (shown.value = true) }, 'Open'),
                        shown.value
                            ? h(UiModal, { title: 'T', onClose: () => (shown.value = false) })
                            : null,
                    ])
            },
        })
        const host = mount(Host, { attachTo: document.body })
        mounted.push(host)
        const opener = host.get('#opener')
        ;(opener.element as HTMLElement).focus()
        await opener.trigger('click')
        await flushPromises()
        await pressEscape()
        await flushPromises()
        expect(document.activeElement?.id).toBe('opener')
    })
})

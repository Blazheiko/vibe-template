import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { i18nEn } from '@/__tests__/i18n'

const reset = vi.hoisted(() => vi.fn())
// The dialog sends through useApiForm, so `callApi` is the seam: `reset` gets the id and the reason.
vi.mock('@/utils/api-client', () => ({
    callApi: (
        _contract: unknown,
        input: { params: { id: string }; body: { reason: string } },
    ): unknown => reset(input.params.id, input.body.reason),
}))

const { default: MfaResetDialog } = await import('../MfaResetDialog.vue')
const { reauthState } = await import('@/composables/useReauth')
const { useEventBus } = await import('@/utils/event-bus')

// An administrator resets the second factors of another account: a reason, a step-up, the
// refusals the server gives.
const target = { id: '7', name: 'Bob' }
const done = { data: { status: 'success' }, error: null }
const refused = (reason: string | undefined, transportCode: number) => ({
    data: { status: 'error', code: 'conflict', message: 'No', ...(reason ? { reason } : {}) },
    error: { message: 'No', code: 'conflict', transportCode },
})
const reauthRequired = {
    data: {
        status: 'error',
        code: 'forbidden',
        reason: 'reauth_required',
        message: 'Confirm it is you',
        details: { kind: 'reauth_required', proofs: ['password'] },
    },
    error: { message: 'forbidden', code: 'forbidden', transportCode: 403 },
}

const mountDialog = () =>
    mount(MfaResetDialog, {
        props: { open: true, target },
        global: { plugins: [i18nEn()], stubs: { teleport: true } },
        attachTo: document.body,
    })
const confirm = async (wrapper: ReturnType<typeof mountDialog>, why = 'Lost the phone') => {
    await wrapper.find('input[maxlength="200"]').setValue(why)
    await wrapper
        .findAll('button')
        .find((button) => /^(Reset|Resetting)/.test(button.text()))
        ?.trigger('click')
    await flushPromises()
}

describe('MfaResetDialog', () => {
    beforeEach(() => {
        reset.mockReset()
        reauthState.open = false
        reauthState.resolve = null
    })

    it('sends the reason and reports the reset', async () => {
        reset.mockResolvedValueOnce(done)
        const wrapper = mountDialog()
        await confirm(wrapper)
        expect(reset).toHaveBeenCalledWith('7', 'Lost the phone')
        expect(wrapper.emitted('done')).toHaveLength(1)
        wrapper.unmount()
    })

    it('words the refusal of the last sign-in method, and stays open', async () => {
        reset.mockResolvedValueOnce(refused('last_sign_in_method', 409))
        const wrapper = mountDialog()
        await confirm(wrapper)
        expect(wrapper.find('[role="alert"]').text()).toContain('no other way to sign in')
        expect(wrapper.emitted('done')).toBeUndefined()
        wrapper.unmount()
    })

    it('says an own account is refused with 403, and a plain failure otherwise', async () => {
        reset.mockResolvedValueOnce(refused(undefined, 403))
        const wrapper = mountDialog()
        await confirm(wrapper)
        expect(wrapper.find('[role="alert"]').text()).toContain('You cannot reset this account')
        reset.mockResolvedValueOnce(refused(undefined, 500))
        await confirm(wrapper)
        expect(wrapper.find('[role="alert"]').text()).toContain('Could not reset')
        wrapper.unmount()
    })

    it('sends again after a successful step-up and stays busy meanwhile', async () => {
        reset.mockResolvedValueOnce(reauthRequired).mockResolvedValueOnce(done)
        const wrapper = mountDialog()
        await confirm(wrapper)
        expect(reauthState.open).toBe(true)
        expect(wrapper.text()).toContain('Resetting')
        reauthState.resolve?.(true)
        await flushPromises()
        expect(reset).toHaveBeenCalledTimes(2)
        expect(wrapper.emitted('done')).toHaveLength(1)
        wrapper.unmount()
    })

    it('shows the step-up refusal when the dialog is cancelled', async () => {
        reset.mockResolvedValueOnce(reauthRequired)
        const wrapper = mountDialog()
        await confirm(wrapper)
        reauthState.resolve?.(false)
        await flushPromises()
        expect(reset).toHaveBeenCalledTimes(1)
        expect(wrapper.find('[role="alert"]').text()).toContain('Confirm it is you')
        expect(wrapper.emitted('done')).toBeUndefined()
        wrapper.unmount()
    })

    it('asks the app to sign in again, without an error in the dialog', async () => {
        const signInAgain = vi.fn()
        useEventBus().on('sign_in_again', signInAgain)
        reset.mockResolvedValueOnce({
            data: {
                status: 'error',
                code: 'forbidden',
                reason: 'sign_in_again_required',
                message: 'Sign in again',
            },
            error: { message: 'forbidden', code: 'forbidden', transportCode: 403 },
        })
        const wrapper = mountDialog()
        await confirm(wrapper)
        expect(signInAgain).toHaveBeenCalledWith('/admin/users')
        expect(wrapper.find('[role="alert"]').exists()).toBe(false)
        useEventBus().off('sign_in_again', signInAgain)
        wrapper.unmount()
    })
})

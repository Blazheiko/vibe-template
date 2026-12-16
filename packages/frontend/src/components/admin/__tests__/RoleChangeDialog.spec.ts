import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { i18nEn } from '@/__tests__/i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const setRole = vi.hoisted(() => vi.fn())
// The dialog sends through useApiForm, so `callApi` is the seam: `setRole` gets the id and the role.
vi.mock('@/utils/api-client', () => ({
    callApi: (
        _contract: unknown,
        input: { params: { id: string }; body: { role: string } },
    ): unknown => setRole(input.params.id, input.body.role),
}))

const { default: RoleChangeDialog } = await import('../RoleChangeDialog.vue')
const { reauthState } = await import('@/composables/useReauth')

// The dialog sends the chosen role and reports the server's answer.
const target = { id: '9', name: 'Ann', role: 'user' as const, emailVerified: true }

const mountDialog = (actorRole: 'admin' | 'user_admin' = 'user_admin') =>
    mount(RoleChangeDialog, {
        props: { open: true, actorRole, target },
        // The modal overlay is teleported to <body>; kept in the wrapper here.
        global: { plugins: [i18nEn()], stubs: { teleport: true } },
        attachTo: document.body,
    })

describe('RoleChangeDialog', () => {
    beforeEach(() => {
        setRole.mockReset()
    })

    it('offers the roles of the delegation policy and sends the chosen one', async () => {
        setRole.mockResolvedValue({
            data: { status: 'success', user: { id: '9', role: 'kb_editor' }, changed: true },
            error: null,
        })
        const wrapper = mountDialog()
        const values = wrapper
            .findAll('input[type="radio"]')
            .map((input) => (input.element as HTMLInputElement).value)
        expect(values).toEqual(['support_operator', 'kb_editor'])

        await wrapper.find('input[value="kb_editor"]').setValue(true)
        await wrapper
            .findAll('button')
            .find((button) => button.text() === 'Change role')
            ?.trigger('click')
        await flushPromises()

        expect(setRole).toHaveBeenCalledWith('9', 'kb_editor')
        expect(wrapper.emitted('changed')).toEqual([['kb_editor']])
        wrapper.unmount()
    })

    it('shows the reason of a refusal and stays open', async () => {
        setRole.mockResolvedValue({
            data: {
                status: 'error',
                code: 'conflict',
                reason: 'identity_unverified',
                message: 'A staff role needs a verified email',
            },
            error: { message: 'conflict', code: 'conflict', transportCode: 409 },
        })
        const wrapper = mountDialog('admin')

        await wrapper.find('input[value="support_operator"]').setValue(true)
        await wrapper
            .findAll('button')
            .find((button) => button.text() === 'Change role')
            ?.trigger('click')
        await flushPromises()

        expect(wrapper.find('[role="alert"]').text()).toBe('A staff role needs a verified email.')
        expect(wrapper.emitted('changed')).toBeUndefined()
        wrapper.unmount()
    })

    // The change is a sensitive action: 403 reauth_required opens the step-up dialog (mounted in
    // App.vue) and the same request is sent again once it succeeded.
    describe('step-up (reauth)', () => {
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
        const changed = {
            data: { status: 'success', user: { id: '9', role: 'kb_editor' }, changed: true },
            error: null,
        }
        const choose = async (wrapper: ReturnType<typeof mountDialog>) => {
            await wrapper.find('input[value="kb_editor"]').setValue(true)
            await wrapper
                .findAll('button')
                .find((button) => button.text() === 'Change role')
                ?.trigger('click')
            await flushPromises()
        }

        beforeEach(() => {
            setActivePinia(createPinia())
            reauthState.open = false
            reauthState.resolve = null
        })

        it('keeps the form busy through the dialog, sends again after it and reports the role', async () => {
            setRole.mockResolvedValueOnce(reauthRequired).mockResolvedValueOnce(changed)
            const wrapper = mountDialog()
            await choose(wrapper)
            expect(reauthState.open).toBe(true)
            // A second click while the step-up is open sends nothing.
            const save = wrapper.findAll('button').find((button) => button.text() === 'Saving...')
            expect(save?.attributes('disabled')).toBeDefined()
            reauthState.resolve?.(true)
            await flushPromises()
            expect(setRole).toHaveBeenCalledTimes(2)
            expect(wrapper.emitted('changed')).toEqual([['kb_editor']])
            wrapper.unmount()
        })

        it('shows the refusal and stays open when the step-up is cancelled', async () => {
            setRole.mockResolvedValueOnce(reauthRequired)
            const wrapper = mountDialog()
            await choose(wrapper)
            reauthState.resolve?.(false)
            await flushPromises()
            expect(setRole).toHaveBeenCalledTimes(1)
            expect(wrapper.find('[role="alert"]').exists()).toBe(true)
            expect(wrapper.emitted('changed')).toBeUndefined()
            wrapper.unmount()
        })

        it('asks the app to sign in again, without an error in the dialog', async () => {
            const signInAgain = vi.fn()
            const { useEventBus } = await import('@/utils/event-bus')
            useEventBus().on('sign_in_again', signInAgain)
            setRole.mockResolvedValueOnce({
                data: {
                    status: 'error',
                    code: 'forbidden',
                    reason: 'sign_in_again_required',
                    message: 'Sign in again',
                },
                error: { message: 'forbidden', code: 'forbidden', transportCode: 403 },
            })
            const wrapper = mountDialog()
            await choose(wrapper)
            expect(signInAgain).toHaveBeenCalledWith('/admin/users')
            expect(wrapper.find('[role="alert"]').exists()).toBe(false)
            useEventBus().off('sign_in_again', signInAgain)
            wrapper.unmount()
        })
    })
})

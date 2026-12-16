// @vitest-environment node
import { describe, expect, it } from 'vitest'

import en from '@/locales/en'
import pl from '@/locales/pl'
import uk from '@/locales/uk'
import { canChangeRoleOf, roleChangeErrorKey, roleOptionsFor } from '../role-options'

// The dialog offers what the delegation policy allows.
const target = (role: Parameters<typeof roleOptionsFor>[1]['role'], emailVerified = true) => ({
    id: '9',
    role,
    emailVerified,
})

describe('role options', () => {
    it('gives an admin every other role, a user_admin only the roles it manages', () => {
        expect(roleOptionsFor('admin', target('user')).map((option) => option.role)).toEqual([
            'support_operator',
            'kb_editor',
            'user_admin',
            'admin',
        ])
        expect(roleOptionsFor('user_admin', target('user')).map((option) => option.role)).toEqual([
            'support_operator',
            'kb_editor',
        ])
        expect(roleOptionsFor('user_admin', target('admin'))).toEqual([])
    })

    it('disables the staff roles for an account without a verified email', () => {
        const options = roleOptionsFor('admin', target('kb_editor', false))
        expect(options.find((option) => option.role === 'user')?.disabledReasonKey).toBeNull()
        expect(options.find((option) => option.role === 'admin')?.disabledReasonKey).toBe(
            'admin.roleDialog.needsVerifiedEmail',
        )
    })

    it('offers no change of the own role, nor of a user outside the policy', () => {
        expect(canChangeRoleOf({ id: '9', role: 'admin' }, target('user'))).toBe(false)
        expect(canChangeRoleOf({ id: '1', role: 'admin' }, target('admin'))).toBe(true)
        expect(canChangeRoleOf({ id: '1', role: 'user_admin' }, target('user_admin'))).toBe(false)
        expect(canChangeRoleOf({ id: '1', role: 'user_admin' }, target('kb_editor'))).toBe(true)
        expect(canChangeRoleOf({ id: '1', role: 'support_operator' }, target('user'))).toBe(false)
        expect(canChangeRoleOf({ id: '1', role: undefined }, target('user'))).toBe(false)
    })

    it.each([
        [409, 'last_admin', 'lastAdmin'],
        [409, 'identity_unverified', 'identityUnverified'],
        [404, undefined, 'notFound'],
        [403, undefined, 'forbidden'],
        [409, 'mfa_not_enrolled', 'mfaNotEnrolled'],
        [429, undefined, 'tooMany'],
        [500, undefined, 'generic'],
    ])('names the text of a %i %s refusal', (status, reason, name) => {
        expect(roleChangeErrorKey(status, reason)).toBe(`admin.roleDialog.errors.${name}`)
    })

    it('has a text, in every language, for every key it names', () => {
        const keys = [
            'lastAdmin',
            'identityUnverified',
            'mfaNotEnrolled',
            'notFound',
            'forbidden',
            'tooMany',
            'generic',
        ]
        for (const locale of [en, uk, pl]) {
            for (const name of keys) {
                expect(
                    locale.admin.roleDialog.errors[name as keyof typeof en.admin.roleDialog.errors],
                ).toBeTruthy()
            }
        }
    })
})

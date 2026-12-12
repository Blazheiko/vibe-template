import { afterEach, describe, expect, it, vi } from 'vitest'

import type { OAuthAccountId } from '#app/shared/domain/ids.js'
import { oauthAccountRepository } from '#app/features/oauth/oauth-account-repository.js'
import { call, notFoundResult, TOO_BIG, USER_7 } from '../../../test-support/controller-inputs.js'

// feat-262 (contract table), the rows of the `oauth` module: the id of a sign-in method to remove
// is refused at 2^63 before the service. The base rows: app/routes/entity-id-inputs.spec.ts (the
// unlink body schema stays there: it is in shared).

const mocks = vi.hoisted(() => ({ unlink: vi.fn() }))

vi.mock('#app/features/oauth/sign-in-methods-service.js', () => ({
    signInMethodsService: { unlink: mocks.unlink },
}))

const { default: SignInMethodsController } =
    await import('#app/features/oauth/sign-in-methods-controller.js')

afterEach(() => {
    vi.clearAllMocks()
})

describe('feat-262 contract table: oauth controller inputs', () => {
    it('unlink: a 2^63 id is 404 without reaching the service', async () => {
        mocks.unlink.mockResolvedValue(notFoundResult())
        expect(
            await call((c) => SignInMethodsController.unlink(c, USER_7), {
                payload: { id: TOO_BIG },
            }),
        ).toBe(404)
        expect(mocks.unlink).not.toHaveBeenCalled()
    })
})

// The row of the `oauth` module: a link id and a user id do not mix up. The call is never
// awaited; the file is checked by the compiler. The base rows: app/shared/domain/ids-call-sites.spec.ts.
describe('row id brands: OAuth links', () => {
    it('refuses a link id swapped with the user id', () => {
        const linkId = 31n as OAuthAccountId
        const unlink = () => [
            oauthAccountRepository.deleteForUser(USER_7, linkId, {} as never),
            // @ts-expect-error a link id is not a user id (Р11: the owner comes first)
            oauthAccountRepository.deleteForUser(linkId, USER_7, {} as never),
        ]
        expect(typeof unlink).toBe('function')
    })
})

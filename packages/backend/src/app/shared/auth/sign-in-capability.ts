import type { UserRow } from '#app/shared/user/user-repository.js'
import type { DbExecutor } from '#database/transaction.js'
import { signInMethodSources } from '#app/ports/index.js'
import { hasRecoveryContactOf, loadMfaFactors } from '#app/shared/auth/mfa/mfa-account.js'
import { staffPolicy } from '#app/shared/auth/mfa/staff-policy.js'
import type { UserId } from '#app/shared/domain/ids.js'

// What an account can still do after a change to its ways in. A change that would leave no way
// to sign in is refused by its caller: the password, a passkey (it signs in on its own) and the
// sign-in methods a module links (OAuth identities, app/ports) each count.

const hasPassword = (user: { password: string | null }): boolean =>
    user.password !== null && user.password !== ''

/** The sign-in methods the modules link to the account, read in `executor`. */
async function linkedMethodCount(userId: UserId, executor: DbExecutor): Promise<number> {
    let total = 0
    for (const source of signInMethodSources()) total += await source.count(userId, executor)
    return total
}

/**
 * What the account can still do after `change`, counted under the user's row
 * lock. A change that would leave no way to sign in is refused; `meetsStaffMfa` is the staff
 * policy of this deployment (`enrolled` of `any` or `passkey`), checked by the factor
 * removals (staffFactorLossError), `hasRecoveryContact` by the passkey rules. `removeLinks`:
 * linked sign-in methods the change removes (one OAuth link the caller found on the account).
 */
export async function signInCapability(
    user: UserRow,
    tx: DbExecutor,
    change: {
        removeLinks?: number
        removePasskey?: boolean
        removePasskeys?: number
        removeTotp?: boolean
    } = {},
): Promise<{ canSignIn: boolean; meetsStaffMfa: boolean; hasRecoveryContact: boolean }> {
    const remainingLinks = Math.max(
        0,
        (await linkedMethodCount(user.id, tx)) - (change.removeLinks ?? 0),
    )
    const factors = await loadMfaFactors(user.id, tx)
    // A passkey signs in on its own, so the last one may be the last way in.
    const removed = (change.removePasskey === true ? 1 : 0) + (change.removePasskeys ?? 0)
    const passkeys = Math.max(0, factors.passkeys - removed)
    return {
        canSignIn: hasPassword(user) || remainingLinks > 0 || passkeys > 0,
        meetsStaffMfa: staffPolicy().enrolled({
            totp: factors.totp !== undefined && change.removeTotp !== true,
            passkeys,
        }),
        hasRecoveryContact: hasRecoveryContactOf(user),
    }
}

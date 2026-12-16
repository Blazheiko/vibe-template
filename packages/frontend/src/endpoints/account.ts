import { callApi } from '@/utils/api-client'
import type { UpdateProfileInput } from 'shared/schemas'
import { accountContracts } from 'shared/contracts'

// The profile of the signed-in user. Absent field unchanged, `null` resets.
export const accountApi = {
    getProfile: () => callApi(accountContracts.getProfile),
    // The current role, read again on reconnect and when the tab is shown.
    getAccess: () => callApi(accountContracts.getAccess),
    updateProfile: (body: UpdateProfileInput) => callApi(accountContracts.updateProfile, { body }),
    // The active sessions of the account.
    listSessions: (cursor?: string) =>
        callApi(accountContracts.listSessions, cursor === undefined ? {} : { query: { cursor } }),
    revokeSession: (id: string) => callApi(accountContracts.revokeSession, { params: { id } }),
    revokeOtherSessions: () =>
        callApi(accountContracts.revokeOtherSessions, { body: {} }, { renewsSession: true }),
}

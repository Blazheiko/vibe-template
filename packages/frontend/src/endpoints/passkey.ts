import type { ApiResponse } from '@/utils/api-error'
import { callApi } from '@/utils/api-client'
import type {
    PasskeyDeleteResponse,
    PasskeyListResponse,
    PasskeyOptionsResponse,
    PasskeyRegisterResponse,
    PasskeyRenameResponse,
} from 'shared/responses'
import type { PasskeyRegisterInput } from 'shared/schemas'
import { passkeyContracts } from 'shared/contracts'

// The passkeys of the signed-in account.
export const passkeyApi = {
    list: (): Promise<ApiResponse<PasskeyListResponse>> => callApi(passkeyContracts.list),
    registerOptions: (): Promise<ApiResponse<PasskeyOptionsResponse>> =>
        callApi(passkeyContracts.registerOptions, { body: {} }),
    register: (body: PasskeyRegisterInput): Promise<ApiResponse<PasskeyRegisterResponse>> =>
        callApi(passkeyContracts.register, { body }),
    rename: (id: string, name: string): Promise<ApiResponse<PasskeyRenameResponse>> =>
        callApi(passkeyContracts.rename, { params: { id }, body: { name } }),
    remove: (id: string): Promise<ApiResponse<PasskeyDeleteResponse>> =>
        callApi(passkeyContracts.remove, { params: { id } }),
}

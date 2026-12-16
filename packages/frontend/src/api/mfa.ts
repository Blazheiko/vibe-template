import type { ApiResponse } from '@/utils/api-error'
import { callApi } from '@/utils/api-client'
import type {
    MfaStatusResponse,
    RecoveryCodesResponse,
    TotpConfirmResponse,
    TotpDisableResponse,
    TotpSetupResponse,
} from 'shared/responses'
import type { TotpConfirmInput } from 'shared/schemas'
import { mfaContracts } from 'shared/contracts'

// The second factors of the signed-in account.
export const mfaApi = {
    status: (): Promise<ApiResponse<MfaStatusResponse>> => callApi(mfaContracts.status),
    totpSetup: (): Promise<ApiResponse<TotpSetupResponse>> =>
        callApi(mfaContracts.totpSetup, { body: {} }),
    totpConfirm: (body: TotpConfirmInput): Promise<ApiResponse<TotpConfirmResponse>> =>
        callApi(mfaContracts.totpConfirm, { body }),
    totpDisable: (): Promise<ApiResponse<TotpDisableResponse>> => callApi(mfaContracts.totpDisable),
    regenerateRecoveryCodes: (): Promise<ApiResponse<RecoveryCodesResponse>> =>
        callApi(mfaContracts.regenerateRecoveryCodes, { body: {} }),
}

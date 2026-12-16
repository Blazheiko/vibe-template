import type { ApiResponse } from '@/utils/api-error'
import { callApi } from '@/utils/api-client'
import type { InitResponse, UpdateWsTokenResponse } from 'shared/responses'
import { mainContracts } from 'shared/contracts'

export const mainApi = {
    init: (): Promise<ApiResponse<InitResponse>> => callApi(mainContracts.init),

    updateWsToken: (): Promise<ApiResponse<UpdateWsTokenResponse>> =>
        callApi(mainContracts.updateWsToken),
}

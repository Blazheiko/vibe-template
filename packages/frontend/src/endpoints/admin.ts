import type { ApiResponse } from '@/utils/api-error'
import { callApi } from '@/utils/api-client'
import type { AdminOnlineUserListResponse, AdminOnlineUserDetailResponse } from 'shared/responses'
import { adminContracts } from 'shared/contracts'

export const adminOnlineUsersApi = {
    list: (): Promise<ApiResponse<AdminOnlineUserListResponse>> =>
        callApi(adminContracts.onlineUsers),

    getById: (id: string): Promise<ApiResponse<AdminOnlineUserDetailResponse>> =>
        callApi(adminContracts.onlineUser, { params: { id } }),
}

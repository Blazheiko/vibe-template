import type { ApiResponse } from '@/utils/api-error'
import { callApi } from '@/utils/api-client'
import type { UploadAvatarResponse, DeleteAvatarResponse } from 'shared/responses'
import { avatarContracts } from 'shared/contracts'

export const avatarApi = {
    upload: (file: Blob): Promise<ApiResponse<UploadAvatarResponse>> =>
        callApi(avatarContracts.upload, {
            body: { fields: {}, files: { avatar: { blob: file, filename: 'avatar.webp' } } },
        }),

    delete: (): Promise<ApiResponse<DeleteAvatarResponse>> => callApi(avatarContracts.remove),
}

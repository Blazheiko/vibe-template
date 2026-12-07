import { EmptyFormInputSchema } from 'shared/schemas'
import { DeleteAvatarResponseSchema, UploadAvatarResponseSchema } from 'shared/responses'
import { avatarContracts } from 'shared/contracts'

import { authenticatedGroup, defineAuthenticatedRoute } from '#app/routing/contract-route.js'
import { AVATAR_MAX_FILE_BYTES, multipartBodyLimit } from '#app/services/shared/upload-limits.js'
import AvatarController from './avatar-controller.js'

// The avatar of the signed-in user: each route names its contract and its schemas here
// (docs/adr/0005-route-contracts.md, "Схеми біля маршруту").
export const avatarRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: avatarContracts.upload,
            schemas: { body: EmptyFormInputSchema, response: UploadAvatarResponseSchema },
            handler: AvatarController.uploadAvatar,
            maxBodySize: multipartBodyLimit(AVATAR_MAX_FILE_BYTES),
            // No upload is buffered for a request without a signed-in cookie.
            signedInBeforeBody: true,
            description: 'Upload user avatar',
        }),
        defineAuthenticatedRoute({
            contract: avatarContracts.remove,
            schemas: { response: DeleteAvatarResponseSchema },
            handler: AvatarController.deleteAvatar,
            description: 'Delete user avatar',
        }),
    ],
    description: 'Avatar routes',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'avatar',
    rateLimit: { windowMs: 60_000, maxRequests: 10 },
})

import {
    EmptyFormInputSchema,
    ListSessionsQuerySchema,
    UpdateProfileInputSchema,
} from 'shared/schemas'
import {
    GetAccessResponseSchema,
    GetProfileResponseSchema,
    ListSessionsResponseSchema,
    RevokeOtherSessionsResponseSchema,
    RevokeSessionResponseSchema,
    UpdateProfileResponseSchema,
} from 'shared/responses'
import { accountContracts as contracts } from 'shared/contracts'

import { authenticatedGroup, defineAuthenticatedRoute } from '#app/http/contract-route.js'
import AccountController from './account-controller.js'
import AccountSessionsController from './account-sessions-controller.js'

// The profile and the active sessions of the signed-in user: each route names its contract and
// its schemas here (docs/adr/0005-route-contracts.md, "Схеми біля маршруту").
export const accountRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: contracts.getProfile,
            schemas: { response: GetProfileResponseSchema },
            handler: AccountController.getProfile,
            description: 'Profile of the current user: name, preferences and revision',
        }),
        defineAuthenticatedRoute({
            contract: contracts.getAccess,
            schemas: { response: GetAccessResponseSchema },
            handler: AccountController.getAccess,
            description: 'Role of the current user, read again by a tab',
        }),
        // #region update-profile-route
        defineAuthenticatedRoute({
            contract: contracts.updateProfile,
            schemas: { body: UpdateProfileInputSchema, response: UpdateProfileResponseSchema },
            handler: AccountController.updateProfile,
            description:
                'Change the name and preferences of the current user (absent field unchanged, null resets)',
        }),
        // #endregion update-profile-route
        defineAuthenticatedRoute({
            contract: contracts.listSessions,
            schemas: { query: ListSessionsQuerySchema, response: ListSessionsResponseSchema },
            handler: AccountSessionsController.listSessions,
            description:
                'Active sessions of the current user: the current one, then pages of the others',
        }),
        defineAuthenticatedRoute({
            contract: contracts.revokeSession,
            schemas: { response: RevokeSessionResponseSchema },
            handler: AccountSessionsController.revokeSession,
            description: 'End one other session of the current user',
        }),
        defineAuthenticatedRoute({
            contract: contracts.revokeOtherSessions,
            schemas: { body: EmptyFormInputSchema, response: RevokeOtherSessionsResponseSchema },
            handler: AccountSessionsController.revokeOtherSessions,
            description: 'End every session of the current user but this one, which is renewed',
        }),
    ],
    description: 'Account profile and session routes',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'account',
})

import type { HttpContext } from '#vendor/types/types.js'
import { authConfig } from '#config/auth.js'
import { getTypedPayload } from '#vendor/utils/validation/get-typed-payload.js'
import { respond } from '#app/controllers/shared/controller-error.js'
import { auditActorFrom } from '#app/controllers/shared/audit-actor.js'
import type {
    AuthMethodsResponse,
    LoginResponse,
    LogoutResponse,
    LogoutAllResponse,
    RegisterEmailResponse,
    RegisterPhoneStartResponse,
    RegisterPhoneConfirmResponse,
    RegisterPhoneCompleteResponse,
} from 'shared'
import type {
    EmptyFormInput,
    LoginInput,
    LogoutInput,
    RegisterEmailInput,
    RegisterPhoneStartInput,
    RegisterPhoneConfirmInput,
    RegisterPhoneCompleteInput,
} from 'shared/schemas'
import { authService } from './auth-service.js'
import { getSessionIdForPhoneBoundFlow } from './phone-bound-session.js'

// Registration, the password sign-in and the end of a session. The logout routes act on the
// session of the request (`context.auth`), not on a user id: their handlers take none, and the
// route still answers 401 before them without a signed-in user.
export default {
    /** What the forms may offer; no session, nothing about the caller. */
    methods: (): AuthMethodsResponse => ({
        status: 'success',
        phonePasswordLogin: authConfig.phonePasswordLogin,
        phoneSms: authConfig.phoneSms,
    }),

    registerByEmail: async (
        context: HttpContext<RegisterEmailInput>,
    ): Promise<RegisterEmailResponse> => {
        const payload = getTypedPayload(context)
        const result = await authService.registerByEmail(
            payload,
            context.auth,
            context.session,
            context.logger,
            { ipAddress: context.httpData.ip ?? '' },
        )
        return respond(context, result)
    },

    startPhoneRegistration: async (
        context: HttpContext<RegisterPhoneStartInput>,
    ): Promise<RegisterPhoneStartResponse> => {
        const payload = getTypedPayload(context)
        const result = await authService.startPhoneRegistration(payload, {
            ipAddress: context.httpData.ip ?? '',
            sessionId: getSessionIdForPhoneBoundFlow(context, 'startPhoneRegistration'),
        })
        return respond(context, result)
    },

    confirmPhoneRegistration: async (
        context: HttpContext<RegisterPhoneConfirmInput>,
    ): Promise<RegisterPhoneConfirmResponse> => {
        const payload = getTypedPayload(context)
        const result = await authService.confirmPhoneRegistration(payload, {
            ipAddress: context.httpData.ip ?? '',
        })
        return respond(context, result)
    },

    completePhoneRegistration: async (
        context: HttpContext<RegisterPhoneCompleteInput>,
    ): Promise<RegisterPhoneCompleteResponse> => {
        const payload = getTypedPayload(context)
        const result = await authService.completePhoneRegistration(
            payload,
            context.auth,
            context.session,
            context.logger,
            {
                sessionId: getSessionIdForPhoneBoundFlow(context, 'completePhoneRegistration'),
            },
        )
        return respond(context, result)
    },

    login: async (context: HttpContext<LoginInput>): Promise<LoginResponse> => {
        const payload = getTypedPayload(context)
        const result = await authService.login(payload, context.auth, context.session, {
            ipAddress: context.httpData.ip ?? '',
        })
        return respond(context, result)
    },

    /** A recovery session ends like a logout. */
    recoveryFinish: async (context: HttpContext<EmptyFormInput>): Promise<LogoutResponse> => {
        const result = await authService.logout(context.auth, context.session)
        return respond(context, result)
    },

    logout: async (context: HttpContext<LogoutInput>): Promise<LogoutResponse> => {
        // Without `pushEndpoint` the logout leaves the push records alone.
        const pushEndpoint = context.httpData.payload?.pushEndpoint
        const result = await authService.logout(context.auth, context.session, { pushEndpoint })
        return respond(context, result)
    },

    logoutAll: async (context: HttpContext<EmptyFormInput>): Promise<LogoutAllResponse> => {
        const result = await authService.logoutAll(
            context.auth,
            context.session,
            auditActorFrom(context),
        )
        return respond(context, result)
    },
}

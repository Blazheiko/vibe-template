import { presentedSessionTokenOf, sessionIdOf } from '#app/domain/secrets.js'
import { UserId } from '#app/domain/ids.js'
import type { HttpContext } from '#vendor/types/types.js'
import { getTypedPayload } from '#vendor/utils/validation/get-typed-payload.js'
import { mapControllerError, respond } from '#app/controllers/shared/controller-error.js'
import { auditActorFrom, proofHolderActor } from '#app/controllers/shared/audit-actor.js'
import { authService } from './auth-service.js'
import { getSessionIdForPhoneBoundFlow } from './phone-bound-session.js'
import { Result } from 'better-result'
import type {
    ChangePasswordResponse,
    ForgotPasswordResponse,
    ResetPasswordResponse,
    VerifyEmailResponse,
    ResendVerificationEmailResponse,
    LinkPhoneStartResponse,
    LinkPhoneConfirmResponse,
    LinkEmailStartResponse,
    ResetPhoneStartResponse,
    ResetPhoneCompleteResponse,
} from 'shared'
import type {
    ChangePasswordInput,
    EmptyFormInput,
    ForgotPasswordInput,
    ResetPasswordInput,
    VerifyEmailInput,
    LinkPhoneStartInput,
    LinkPhoneConfirmInput,
    LinkEmailStartInput,
    ResetPhoneStartInput,
    ResetPhoneCompleteInput,
} from 'shared/schemas'
import { emailVerificationService } from './email-verification-service.js'
import { GENERIC_RESET_MESSAGE, passwordResetService } from './password-reset-service.js'
import { wsSessionRevocation } from '#app/services/auth/ws-session-revocation.js'

// The password change and reset, the email verification and the phone and email links. The
// handlers of the signed-in routes get the user id from signedInRoute (routes.ts); the reset and
// verification routes are open to a caller without a session.
export default {
    changePassword: async (
        context: HttpContext<ChangePasswordInput>,
        userId: UserId,
    ): Promise<ChangePasswordResponse> => {
        const payload = getTypedPayload(context)
        // Before the renewal replaces it: the connections were opened from this id.
        const sessionId = context.session.sessionInfo?.id
        const result = await authService.changePassword(
            userId,
            payload,
            presentedSessionTokenOf(context.auth.getPresentedUserToken()),
            () => context.session.isStored(),
            sessionId,
            auditActorFrom(context),
            context.session.sessionInfo?.data.auth,
        )
        if (Result.isError(result)) {
            return mapControllerError(context, result.error)
        }

        // The password is already changed: a failed session renewal does not undo
        // that, so the answer stays a success and says the session was not renewed.
        // The previous session may be gone; the client then signs in again.
        // Since ADR 0004 a storage failure throws instead of returning an error: both mean
        // the same here and must not turn a done password change into a 500.
        const renewed = await authService
            .renewSession(context.auth, context.session, result.value.sessionToken)
            .catch((err: unknown) => Result.err(err))
        if (Result.isError(renewed)) {
            context.logger.error(
                { err: renewed.error },
                'Session renewal after password change failed',
            )
            // The service spared this session's connections for the renewal. Without
            // one they belong to a revoked session; the client signs in again.
            if (sessionId !== undefined) {
                wsSessionRevocation.closeUserConnections(userId, {
                    sessionId: sessionIdOf(sessionId),
                })
            }
            return { status: 'success', sessionRenewed: false }
        }

        return { status: 'success', sessionRenewed: true, ...renewed.value }
    },

    forgotPassword: async (
        context: HttpContext<ForgotPasswordInput>,
    ): Promise<ForgotPasswordResponse> => {
        const payload = getTypedPayload(context)
        const result = await passwordResetService.requestPasswordReset(payload.email, {
            ipAddress: context.httpData.ip ?? '',
        })
        return {
            status: 'success',
            message: Result.isOk(result) ? result.value.message : GENERIC_RESET_MESSAGE,
        }
    },

    startPhonePasswordReset: async (
        context: HttpContext<ResetPhoneStartInput>,
    ): Promise<ResetPhoneStartResponse> => {
        const payload = getTypedPayload(context)
        const result = await passwordResetService.startPhonePasswordReset(
            payload.phone,
            payload.defaultCountry,
            {
                ipAddress: context.httpData.ip ?? '',
                sessionId: getSessionIdForPhoneBoundFlow(context, 'startPhonePasswordReset'),
            },
        )
        return respond(context, result, (value) => ({ status: 'success', ...value }))
    },

    resetPassword: async (
        context: HttpContext<ResetPasswordInput>,
    ): Promise<ResetPasswordResponse> => {
        const payload = getTypedPayload(context)
        const result = await passwordResetService.resetPassword(
            payload.token,
            payload.password,
            payload.passwordConfirm,
            { ipAddress: context.httpData.ip ?? '' },
            proofHolderActor(context, 'email_link'),
        )
        // The service's reasons (invalid_token, expired_token, used_token, token_required,
        // passwords_mismatch) pass through the canonical error body as they are.
        return respond(context, result, ({ signInMethods }) => ({
            status: 'success' as const,
            signInMethods,
        }))
    },

    completePhonePasswordReset: async (
        context: HttpContext<ResetPhoneCompleteInput>,
    ): Promise<ResetPhoneCompleteResponse> => {
        const payload = getTypedPayload(context)
        const result = await passwordResetService.completePhonePasswordReset(
            payload.challengeId,
            payload.code,
            payload.password,
            payload.passwordConfirm,
            { ipAddress: context.httpData.ip ?? '' },
            proofHolderActor(context, 'sms_code'),
        )
        return respond(context, result, ({ signInMethods }) => ({
            status: 'success' as const,
            message: 'Password reset successfully',
            signInMethods,
        }))
    },

    verifyEmail: async (context: HttpContext<VerifyEmailInput>): Promise<VerifyEmailResponse> => {
        const payload = getTypedPayload(context)
        const userId = context.auth.getUserId()
        const result = await emailVerificationService.verifyEmail(
            payload.token,
            { ipAddress: context.httpData.ip ?? '' },
            {
                userId: userId === null ? null : UserId.of(userId),
                presentedSessionToken: presentedSessionTokenOf(
                    context.auth.getPresentedUserToken(),
                ),
                ...(payload.password !== undefined ? { password: payload.password } : {}),
            },
            { requestId: context.requestId, logger: context.logger },
        )
        return respond(context, result, (value) => ({ status: 'success', message: value.message }))
    },

    resendVerificationEmail: async (
        context: HttpContext<EmptyFormInput>,
        userId: UserId,
    ): Promise<ResendVerificationEmailResponse> => {
        const result = await emailVerificationService.queueVerificationEmail(userId, () =>
            context.session.isStored(),
        )
        return respond(context, result, (value) => ({ status: 'success', message: value.message }))
    },

    startPhoneLink: async (
        context: HttpContext<LinkPhoneStartInput>,
        userId: UserId,
    ): Promise<LinkPhoneStartResponse> => {
        const payload = getTypedPayload(context)
        const result = await authService.startPhoneLink(userId, payload, {
            ipAddress: context.httpData.ip ?? '',
            sessionId: getSessionIdForPhoneBoundFlow(context, 'startPhoneLink'),
            presentedSessionToken: presentedSessionTokenOf(context.auth.getPresentedUserToken()),
            sessionStored: () => context.session.isStored(),
            sessionAuth: context.session.sessionInfo?.data.auth,
        })
        return respond(context, result)
    },

    confirmPhoneLink: async (
        context: HttpContext<LinkPhoneConfirmInput>,
        userId: UserId,
    ): Promise<LinkPhoneConfirmResponse> => {
        const payload = getTypedPayload(context)
        const result = await authService.confirmPhoneLink(
            userId,
            payload,
            {
                ipAddress: context.httpData.ip ?? '',
                sessionId: getSessionIdForPhoneBoundFlow(context, 'confirmPhoneLink'),
                presentedSessionToken: presentedSessionTokenOf(
                    context.auth.getPresentedUserToken(),
                ),
                sessionStored: () => context.session.isStored(),
            },
            auditActorFrom(context),
        )
        return respond(context, result)
    },

    startEmailLink: async (
        context: HttpContext<LinkEmailStartInput>,
        userId: UserId,
    ): Promise<LinkEmailStartResponse> => {
        const payload = getTypedPayload(context)
        const result = await authService.startEmailLink(
            userId,
            payload,
            presentedSessionTokenOf(context.auth.getPresentedUserToken()),
            () => context.session.isStored(),
            context.session.sessionInfo?.data.auth,
        )
        return respond(context, result)
    },
}

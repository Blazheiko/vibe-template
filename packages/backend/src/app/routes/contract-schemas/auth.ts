import {
    ChangePasswordInputSchema,
    EmptyFormInputSchema,
    ForgotPasswordInputSchema,
    LinkEmailStartInputSchema,
    LinkPhoneConfirmInputSchema,
    LinkPhoneStartInputSchema,
    LoginInputSchema,
    LogoutInputSchema,
    RegisterEmailInputSchema,
    RegisterPhoneCompleteInputSchema,
    RegisterPhoneConfirmInputSchema,
    RegisterPhoneStartInputSchema,
    ResetPasswordInputSchema,
    ResetPhoneCompleteInputSchema,
    ResetPhoneStartInputSchema,
    UnlinkSignInMethodInputSchema,
    VerifyEmailInputSchema,
} from 'shared/schemas'
import * as ResponseSchemas from 'shared/responses'
import { authContracts } from 'shared/contracts'
import { contractSchemas } from '#app/routing/contract-registry.js'

// Every auth contract but those of app/features/mfa, which name their schemas next to the route:
// the passwordless sign-in, the second sign-in step and the step-up.
const {
    passkeyOptions: _passkeyOptions,
    passkeyVerify: _passkeyVerify,
    mfaVerify: _mfaVerify,
    mfaState: _mfaState,
    mfaWebauthnOptions: _mfaWebauthnOptions,
    reauthOptions: _reauthOptions,
    reauth: _reauth,
    reauthWebauthnOptions: _reauthWebauthnOptions,
    ...routedHere
} = authContracts

export const authSchemas = contractSchemas(routedHere, {
    login: { body: LoginInputSchema, response: ResponseSchemas.LoginResponseSchema },
    methods: { response: ResponseSchemas.AuthMethodsResponseSchema },
    recoveryFinish: { body: EmptyFormInputSchema, response: ResponseSchemas.LogoutResponseSchema },
    registerEmail: {
        body: RegisterEmailInputSchema,
        response: ResponseSchemas.RegisterEmailResponseSchema,
    },
    registerPhoneStart: {
        body: RegisterPhoneStartInputSchema,
        response: ResponseSchemas.RegisterPhoneStartResponseSchema,
    },
    registerPhoneConfirm: {
        body: RegisterPhoneConfirmInputSchema,
        response: ResponseSchemas.RegisterPhoneConfirmResponseSchema,
    },
    registerPhoneComplete: {
        body: RegisterPhoneCompleteInputSchema,
        response: ResponseSchemas.RegisterPhoneCompleteResponseSchema,
    },
    logout: { body: LogoutInputSchema, response: ResponseSchemas.LogoutResponseSchema },
    logoutAll: { body: EmptyFormInputSchema, response: ResponseSchemas.LogoutAllResponseSchema },
    changePassword: {
        body: ChangePasswordInputSchema,
        response: ResponseSchemas.ChangePasswordResponseSchema,
    },
    verifyEmail: {
        body: VerifyEmailInputSchema,
        response: ResponseSchemas.VerifyEmailResponseSchema,
    },
    resendVerificationEmail: {
        body: EmptyFormInputSchema,
        response: ResponseSchemas.ResendVerificationEmailResponseSchema,
    },
    forgotPassword: {
        body: ForgotPasswordInputSchema,
        response: ResponseSchemas.ForgotPasswordResponseSchema,
    },
    resetPhoneStart: {
        body: ResetPhoneStartInputSchema,
        response: ResponseSchemas.ResetPhoneStartResponseSchema,
    },
    resetPhoneComplete: {
        body: ResetPhoneCompleteInputSchema,
        response: ResponseSchemas.ResetPhoneCompleteResponseSchema,
    },
    resetPassword: {
        body: ResetPasswordInputSchema,
        response: ResponseSchemas.ResetPasswordResponseSchema,
    },
    linkPhoneStart: {
        body: LinkPhoneStartInputSchema,
        response: ResponseSchemas.LinkPhoneStartResponseSchema,
    },
    linkPhoneConfirm: {
        body: LinkPhoneConfirmInputSchema,
        response: ResponseSchemas.LinkPhoneConfirmResponseSchema,
    },
    linkEmailStart: {
        body: LinkEmailStartInputSchema,
        response: ResponseSchemas.LinkEmailStartResponseSchema,
    },
    signInMethods: { response: ResponseSchemas.GetSignInMethodsResponseSchema },
    unlinkSignInMethod: {
        body: UnlinkSignInMethodInputSchema,
        response: ResponseSchemas.UnlinkSignInMethodResponseSchema,
    },
})

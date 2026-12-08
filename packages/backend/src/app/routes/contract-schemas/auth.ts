import {
    ChangePasswordInputSchema,
    EmptyFormInputSchema,
    ForgotPasswordInputSchema,
    LinkEmailStartInputSchema,
    LinkPhoneConfirmInputSchema,
    LinkPhoneStartInputSchema,
    ResetPasswordInputSchema,
    ResetPhoneCompleteInputSchema,
    ResetPhoneStartInputSchema,
    UnlinkSignInMethodInputSchema,
    VerifyEmailInputSchema,
} from 'shared/schemas'
import * as ResponseSchemas from 'shared/responses'
import { authContracts } from 'shared/contracts'
import { contractSchemas } from '#app/routing/contract-registry.js'

// The auth contracts routed with registry schemas: the password change and reset, the email
// verification, the phone and email links and the sign-in methods. Registration, sign-in and
// sign-out (app/features/auth) and the second sign-in step, the passwordless sign-in and the
// step-up (app/features/mfa) name their schemas next to the route.
const routedHere = {
    changePassword: authContracts.changePassword,
    forgotPassword: authContracts.forgotPassword,
    resetPhoneStart: authContracts.resetPhoneStart,
    resetPhoneComplete: authContracts.resetPhoneComplete,
    resetPassword: authContracts.resetPassword,
    verifyEmail: authContracts.verifyEmail,
    resendVerificationEmail: authContracts.resendVerificationEmail,
    linkPhoneStart: authContracts.linkPhoneStart,
    linkPhoneConfirm: authContracts.linkPhoneConfirm,
    linkEmailStart: authContracts.linkEmailStart,
    signInMethods: authContracts.signInMethods,
    unlinkSignInMethod: authContracts.unlinkSignInMethod,
}

export const authSchemas = contractSchemas(routedHere, {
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

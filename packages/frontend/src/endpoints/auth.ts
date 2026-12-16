import type { ApiResponse } from '@/utils/api-error'
import { callApi } from '@/utils/api-client'
import type {
    AuthMethodsResponse,
    OAuthProvidersResponse,
    OAuthLinkConfirmResponse,
    EmailLinkResendResponse,
    InitResponse,
    LoginResponse,
    MfaStateResponse,
    ChangePasswordResponse,
    ForgotPasswordResponse,
    LogoutAllResponse,
    LogoutResponse,
    VerifyEmailResponse,
    ResendVerificationEmailResponse,
    ResetPasswordResponse,
    RegisterEmailResponse,
    RegisterPhoneStartResponse,
    RegisterPhoneConfirmResponse,
    RegisterPhoneCompleteResponse,
    LinkPhoneStartResponse,
    LinkPhoneConfirmResponse,
    LinkEmailStartResponse,
    ResetPhoneStartResponse,
    ResetPhoneCompleteResponse,
    GetSignInMethodsResponse,
    UnlinkSignInMethodResponse,
    ReauthResponse,
    PasskeyChallengeResponse,
    PasskeyLoginOptionsResponse,
} from 'shared/responses'
import type {
    ChangePasswordInput,
    ForgotPasswordInput,
    LoginInput,
    ResetPasswordInput,
    VerifyEmailInput,
    OAuthLinkConfirmInput,
    RegisterEmailInput,
    RegisterPhoneStartInput,
    RegisterPhoneConfirmInput,
    RegisterPhoneCompleteInput,
    LinkPhoneStartInput,
    LinkPhoneConfirmInput,
    LinkEmailStartInput,
    ResetPhoneStartInput,
    ResetPhoneCompleteInput,
    MfaVerifyInput,
    ReauthInput,
    PasskeyLoginInput,
} from 'shared/schemas'
import { authContracts, mainContracts, oauthContracts } from 'shared/contracts'

export const authApi = {
    getOAuthProviders: (): Promise<ApiResponse<OAuthProvidersResponse>> =>
        callApi(oauthContracts.providers),

    /**
     * GET /main/init to learn whose session this is after a registration whose
     * answer was lost. `public`: a 401 is the answer (an anonymous session), not a lost session
     * for the app to recover.
     */
    sessionCheck: (): Promise<ApiResponse<InitResponse>> =>
        callApi(mainContracts.init, undefined, { csrfRecovery: 'public' }),

    /** The phone capabilities of the backend; no session needed. */
    getAuthMethods: (options?: {
        signal?: AbortSignal
    }): Promise<ApiResponse<AuthMethodsResponse>> =>
        callApi(authContracts.methods, undefined, options),

    /**
     * The mailed link that confirms an OAuth link. It works only in the browser
     * session that started the sign-in, which is usually still anonymous: `public` recovery.
     */
    confirmOAuthLink: (
        body: OAuthLinkConfirmInput,
    ): Promise<ApiResponse<OAuthLinkConfirmResponse>> =>
        callApi(oauthContracts.confirmLink, { body }, { csrfRecovery: 'public' }),

    /** Send again the link that confirms the address of an account without one. */
    resendOAuthEmailLink: (): Promise<ApiResponse<EmailLinkResendResponse>> =>
        callApi(oauthContracts.resendEmailLink, { body: {} }),

    login: (body: LoginInput): Promise<ApiResponse<LoginResponse>> =>
        callApi(authContracts.login, { body }, { csrfRecovery: 'public' }),

    registerEmail: (body: RegisterEmailInput): Promise<ApiResponse<RegisterEmailResponse>> =>
        callApi(authContracts.registerEmail, { body }, { csrfRecovery: 'public' }),

    registerPhoneStart: (
        body: RegisterPhoneStartInput,
    ): Promise<ApiResponse<RegisterPhoneStartResponse>> =>
        callApi(authContracts.registerPhoneStart, { body }, { csrfRecovery: 'public' }),

    registerPhoneConfirm: (
        body: RegisterPhoneConfirmInput,
    ): Promise<ApiResponse<RegisterPhoneConfirmResponse>> =>
        callApi(authContracts.registerPhoneConfirm, { body }, { csrfRecovery: 'public' }),

    registerPhoneComplete: (
        body: RegisterPhoneCompleteInput,
    ): Promise<ApiResponse<RegisterPhoneCompleteResponse>> =>
        callApi(authContracts.registerPhoneComplete, { body }, { csrfRecovery: 'public' }),

    /** `pushEndpoint`: this browser's push subscription, deleted with the session. */
    logout: (pushEndpoint: string | null = null): Promise<ApiResponse<LogoutResponse>> =>
        callApi(
            authContracts.logout,
            { body: pushEndpoint === null ? {} : { pushEndpoint } },
            { sessionAfter: 'anonymous' },
        ),

    logoutAll: (): Promise<ApiResponse<LogoutAllResponse>> =>
        callApi(authContracts.logoutAll, { body: {} }, { sessionAfter: 'anonymous' }),

    changePassword: (body: ChangePasswordInput): Promise<ApiResponse<ChangePasswordResponse>> =>
        // It renews this session; a 401 of a request sent from the old one is stale.
        callApi(authContracts.changePassword, { body }, { renewsSession: true }),

    forgotPassword: (body: ForgotPasswordInput): Promise<ApiResponse<ForgotPasswordResponse>> =>
        callApi(authContracts.forgotPassword, { body }, { csrfRecovery: 'public' }),

    startPhonePasswordReset: (
        body: ResetPhoneStartInput,
    ): Promise<ApiResponse<ResetPhoneStartResponse>> =>
        callApi(authContracts.resetPhoneStart, { body }, { csrfRecovery: 'public' }),

    completePhonePasswordReset: (
        body: ResetPhoneCompleteInput,
    ): Promise<ApiResponse<ResetPhoneCompleteResponse>> =>
        callApi(authContracts.resetPhoneComplete, { body }, { csrfRecovery: 'public' }),

    resetPassword: (body: ResetPasswordInput): Promise<ApiResponse<ResetPasswordResponse>> =>
        callApi(authContracts.resetPassword, { body }, { csrfRecovery: 'public' }),

    verifyEmail: (body: VerifyEmailInput): Promise<ApiResponse<VerifyEmailResponse>> =>
        callApi(authContracts.verifyEmail, { body }, { csrfRecovery: 'public' }),

    resendVerificationEmail: (): Promise<ApiResponse<ResendVerificationEmailResponse>> =>
        callApi(authContracts.resendVerificationEmail, { body: {} }),

    startPhoneLink: (body: LinkPhoneStartInput): Promise<ApiResponse<LinkPhoneStartResponse>> =>
        callApi(authContracts.linkPhoneStart, { body }),

    confirmPhoneLink: (
        body: LinkPhoneConfirmInput,
    ): Promise<ApiResponse<LinkPhoneConfirmResponse>> =>
        callApi(authContracts.linkPhoneConfirm, { body }),

    startEmailLink: (body: LinkEmailStartInput): Promise<ApiResponse<LinkEmailStartResponse>> =>
        callApi(authContracts.linkEmailStart, { body }),

    // The OAuth identities linked to the account.
    signInMethods: (): Promise<ApiResponse<GetSignInMethodsResponse>> =>
        callApi(authContracts.signInMethods, {}),

    unlinkSignInMethod: (body: { id: string }): Promise<ApiResponse<UnlinkSignInMethodResponse>> =>
        callApi(authContracts.unlinkSignInMethod, { body }),

    // The second sign-in step. The ticket travels
    // in an HttpOnly cookie; the session is still anonymous, so `public` recovery.
    mfaVerify: (body: MfaVerifyInput): Promise<ApiResponse<LoginResponse>> =>
        callApi(authContracts.mfaVerify, { body }, { csrfRecovery: 'public' }),

    // Whether this browser holds a second step a reload took out of memory.
    mfaState: (): Promise<ApiResponse<MfaStateResponse>> =>
        callApi(authContracts.mfaState, { body: {} }, { csrfRecovery: 'public' }),

    // A passkey as the second step (its challenge is bound to the ticket cookie).
    mfaWebauthnOptions: (): Promise<ApiResponse<PasskeyChallengeResponse>> =>
        callApi(authContracts.mfaWebauthnOptions, { body: {} }, { csrfRecovery: 'public' }),

    // A sign-in with a passkey alone.
    passkeyOptions: (): Promise<ApiResponse<PasskeyLoginOptionsResponse>> =>
        callApi(authContracts.passkeyOptions, { body: {} }, { csrfRecovery: 'public' }),
    passkeyVerify: (body: PasskeyLoginInput): Promise<ApiResponse<LoginResponse>> =>
        callApi(authContracts.passkeyVerify, { body }, { csrfRecovery: 'public' }),

    // The options of a passkey step-up of this session.
    reauthWebauthnOptions: (): Promise<ApiResponse<PasskeyChallengeResponse>> =>
        callApi(authContracts.reauthWebauthnOptions, { body: {} }),

    reauth: (body: ReauthInput): Promise<ApiResponse<ReauthResponse>> =>
        callApi(authContracts.reauth, { body }),

    // Ends a recovery session; an ordinary sign-in follows.
    recoveryFinish: (): Promise<ApiResponse<LogoutResponse>> =>
        callApi(authContracts.recoveryFinish, { body: {} }, { sessionAfter: 'anonymous' }),
}

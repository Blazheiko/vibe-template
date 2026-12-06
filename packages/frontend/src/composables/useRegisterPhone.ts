import { ref, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ApiResponse } from '@/utils/api-error'
import type {
    InitResponse,
    RegisterPhoneCompleteResponse,
    RegisterPhoneConfirmResponse,
    RegisterPhoneStartResponse,
} from 'shared/responses'
import type { SignedInUser } from '@/composables/useCompleteSignIn'

// feat-352 (Р2): registration by phone from the one registration form. The form is filled once
// (number, name, password, consent); the code is sent, entered, and the account is created right
// after the code is confirmed. confirm → complete can partly succeed, so this is a small state
// machine (docs/plan/register-identifier-plan.md, "Confirm → complete").

export interface RegisterPhoneForm {
    phone: string
    name: string
    password: string
}

/**
 * - `form`: the registration form (field and form errors shown there);
 * - `code`: the code is asked for;
 * - `code-unverified`: the answer to the code was lost; a new code can be asked for;
 * - `retry-complete`: the account may not exist yet and the session is anonymous: retry;
 * - `check-session`: whether the account exists is unknown: check the session again;
 * - `other-account`: this browser is signed in to another account.
 */
export type RegisterPhoneStep =
    'form' | 'code' | 'code-unverified' | 'retry-complete' | 'check-session' | 'other-account'

export type RegisterPhoneFieldErrors = Partial<Record<'phone' | 'name' | 'password', string>>

export interface RegisterPhoneDeps {
    start: (body: { phone: string }) => Promise<ApiResponse<RegisterPhoneStartResponse>>
    confirm: (body: {
        challengeId: string
        code: string
    }) => Promise<ApiResponse<RegisterPhoneConfirmResponse>>
    complete: (body: {
        challengeId: string
        name: string
        password: string
    }) => Promise<ApiResponse<RegisterPhoneCompleteResponse>>
    /** GET /main/init without the app's 401 handling. */
    session: () => Promise<ApiResponse<InitResponse>>
    now: () => number
    onSignedIn: (user: SignedInUser) => void
    /** 409: an account with this number exists; offer the sign-in with it. */
    onAccountExists: (phone: string) => void
}

interface Confirmation {
    challengeId: string
    /** The number the code was sent to, without separators. */
    phone: string
    expiresAt: number
    resendAvailableAt: number
    confirmed: boolean
}

type SessionCheck =
    | { kind: 'own'; user: SignedInUser }
    | { kind: 'anonymous' }
    | { kind: 'other' }
    | { kind: 'unknown' }

/** A number as the backend stores it, for comparing: separators dropped. */
export const comparablePhone = (value: string): string => value.trim().replace(/[\s()-]/g, '')

const isLost = (transportCode: number): boolean => transportCode === 0 || transportCode >= 500

const messageOf = (data: unknown, fallback: string): string => {
    if (typeof data === 'object' && data !== null && 'message' in data) {
        const message = (data as { message?: unknown }).message
        if (typeof message === 'string' && message !== '') return message
    }
    return fallback
}

const issuesOf = (data: unknown): { path: string; message: string }[] => {
    if (typeof data !== 'object' || data === null) return []
    const details = (data as { details?: unknown }).details
    if (typeof details !== 'object' || details === null) return []
    const issues = (details as { issues?: unknown }).issues
    return Array.isArray(issues)
        ? issues.filter(
              (issue): issue is { path: string; message: string } =>
                  typeof issue === 'object' &&
                  issue !== null &&
                  typeof (issue as { path?: unknown }).path === 'string' &&
                  typeof (issue as { message?: unknown }).message === 'string',
          )
        : []
}

const parseTime = (iso: string | undefined, fallback: number): number => {
    const ms = iso === undefined ? Number.NaN : Date.parse(iso)
    return Number.isNaN(ms) ? fallback : ms
}

export function useRegisterPhone(deps: RegisterPhoneDeps): {
    step: Ref<RegisterPhoneStep>
    loading: Ref<boolean>
    formError: Ref<string>
    fieldErrors: Ref<RegisterPhoneFieldErrors>
    codeError: Ref<string>
    resendAvailableAt: Ref<number | null>
    submit: (form: RegisterPhoneForm) => Promise<void>
    confirmCode: (code: string) => Promise<void>
    resendCode: () => Promise<void>
    retryComplete: () => Promise<void>
    recheckSession: () => Promise<void>
    back: () => void
    reset: () => void
} {
    const { t } = useI18n()

    const step = ref<RegisterPhoneStep>('form')
    const loading = ref(false)
    const formError = ref('')
    const fieldErrors = ref<RegisterPhoneFieldErrors>({})
    const codeError = ref('')
    const resendAvailableAt = ref<number | null>(null)

    let confirmation: Confirmation | null = null
    let lastForm: RegisterPhoneForm | null = null
    // Bumped by every exit from the flow (back, reset): an answer of an older epoch is dropped
    // and starts nothing after it.
    let epoch = 0

    const clearErrors = (): void => {
        formError.value = ''
        fieldErrors.value = {}
        codeError.value = ''
    }

    const run = async <T>(work: () => Promise<T>): Promise<{ value: T } | null> => {
        const mine = epoch
        loading.value = true
        try {
            const value = await work()
            return mine === epoch ? { value } : null
        } catch (err: unknown) {
            console.error('Phone registration failed:', err)
            if (mine === epoch) formError.value = t('auth.errorServer')
            return null
        } finally {
            if (mine === epoch) loading.value = false
        }
    }

    const checkSession = async (): Promise<SessionCheck | null> => {
        const checked = await run(() => deps.session())
        if (checked === null) return null
        const { data, error } = checked.value
        if (error !== null)
            return error.transportCode === 401 ? { kind: 'anonymous' } : { kind: 'unknown' }
        const user = data !== null && 'user' in data ? data.user : undefined
        if (user === undefined) return { kind: 'anonymous' }
        const phone =
            confirmation?.phone ?? (lastForm !== null ? comparablePhone(lastForm.phone) : '')
        return typeof user.phone === 'string' && comparablePhone(user.phone) === phone
            ? { kind: 'own', user: user }
            : { kind: 'other' }
    }

    // After an outcome that may have created the account.
    const settleUncertain = async (): Promise<void> => {
        const session = await checkSession()
        if (session === null) return
        switch (session.kind) {
            case 'own':
                deps.onSignedIn(session.user)
                return
            case 'anonymous':
                step.value = 'retry-complete'
                return
            case 'other':
                step.value = 'other-account'
                return
            case 'unknown':
                step.value = 'check-session'
        }
    }

    const sendCode = async (phone: string): Promise<void> => {
        const started = await run(() => deps.start({ phone: phone.trim() }))
        if (started === null) return
        const { data, error } = started.value
        if (error !== null || data?.status !== 'success') {
            formError.value = messageOf(data, error?.message ?? t('auth.errorServer'))
            step.value = 'form'
            return
        }
        const now = deps.now()
        confirmation = {
            challengeId: data.challengeId,
            phone: comparablePhone(phone),
            expiresAt: parseTime(data.expiresAt, now + 10 * 60_000),
            resendAvailableAt: parseTime(data.resendAvailableAt, now + 60_000),
            confirmed: false,
        }
        resendAvailableAt.value = confirmation.resendAvailableAt
        step.value = 'code'
    }

    const complete = async (): Promise<void> => {
        if (confirmation === null || lastForm === null) {
            step.value = 'form'
            return
        }
        const body = {
            challengeId: confirmation.challengeId,
            name: lastForm.name.trim(),
            password: lastForm.password,
        }
        const completed = await run(() => deps.complete(body))
        if (completed === null) return
        const { data, error } = completed.value

        if (error === null && data?.status === 'success' && data.user !== undefined) {
            deps.onSignedIn(data.user)
            return
        }

        const code = error?.transportCode ?? 0
        if (error !== null && code === 422) {
            const errors: RegisterPhoneFieldErrors = {}
            for (const issue of issuesOf(data)) {
                if (issue.path === 'name' || issue.path === 'password') {
                    errors[issue.path] ??= issue.message
                }
            }
            fieldErrors.value = errors
            if (Object.keys(errors).length === 0) formError.value = messageOf(data, error.message)
            step.value = 'form'
            return
        }
        if (error !== null && code === 409) {
            const session = await checkSession()
            if (session === null) return
            if (session.kind === 'own') deps.onSignedIn(session.user)
            else deps.onAccountExists(lastForm.phone.trim())
            return
        }
        if (error !== null && code === 400) {
            const session = await checkSession()
            if (session === null) return
            if (session.kind === 'own') {
                deps.onSignedIn(session.user)
                return
            }
            confirmation = null
            resendAvailableAt.value = null
            formError.value = t('auth.phoneConfirmationExpired')
            step.value = 'form'
            return
        }
        if (error !== null && code === 429) {
            formError.value = messageOf(data, error.message)
            step.value = 'form'
            return
        }
        await settleUncertain()
    }

    const submit = async (form: RegisterPhoneForm): Promise<void> => {
        clearErrors()
        lastForm = { ...form }
        const phone = comparablePhone(form.phone)
        const current = confirmation
        if (current !== null && current.phone === phone && deps.now() < current.expiresAt) {
            if (current.confirmed) {
                await complete()
            } else {
                step.value = 'code'
            }
            return
        }
        confirmation = null
        resendAvailableAt.value = null
        await sendCode(form.phone)
    }

    const confirmCode = async (code: string): Promise<void> => {
        codeError.value = ''
        const current = confirmation
        if (current === null) {
            step.value = 'form'
            return
        }
        const confirmed = await run(() =>
            deps.confirm({ challengeId: current.challengeId, code: code.trim() }),
        )
        if (confirmed === null) return
        const { data, error } = confirmed.value
        if (error !== null && isLost(error.transportCode)) {
            step.value = 'code-unverified'
            return
        }
        if (error !== null || data?.status !== 'success') {
            codeError.value = messageOf(data, error?.message ?? t('auth.errorServer'))
            return
        }
        current.confirmed = true
        await complete()
    }

    const resendCode = async (): Promise<void> => {
        if (lastForm === null) return
        const at = resendAvailableAt.value
        if (at !== null && deps.now() < at) return
        clearErrors()
        confirmation = null
        await sendCode(lastForm.phone)
    }

    const retryComplete = async (): Promise<void> => {
        clearErrors()
        await complete()
    }

    const recheckSession = async (): Promise<void> => {
        clearErrors()
        await settleUncertain()
    }

    const back = (): void => {
        epoch += 1
        loading.value = false
        clearErrors()
        step.value = 'form'
    }

    const reset = (): void => {
        epoch += 1
        loading.value = false
        clearErrors()
        confirmation = null
        lastForm = null
        resendAvailableAt.value = null
        step.value = 'form'
    }

    return {
        step,
        loading,
        formError,
        fieldErrors,
        codeError,
        resendAvailableAt,
        submit,
        confirmCode,
        resendCode,
        retryComplete,
        recheckSession,
        back,
        reset,
    }
}

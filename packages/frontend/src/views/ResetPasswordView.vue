<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { authApi } from '@/utils/api'
import { clearUrlToken, readUrlToken } from '@/utils/one-time-url-token'
import { getResponseMessage, hasErrorCode, hasResponseError } from '@/utils/response-normalizer'
import { ErrorCode } from 'shared/errors'
import { oauthProviderLabel } from '@/utils/oauth-provider-label'
import { PASSWORD_PROBLEM_MESSAGE_KEY, passwordLengthProblem } from '@/utils/validate-password'
import UiButton from '@/components/ui/UiButton.vue'
import UiField from '@/components/ui/UiField.vue'
import UiInput from '@/components/ui/UiInput.vue'
import UiReadingPage from '@/components/ui/UiReadingPage.vue'

defineOptions({
    name: 'ResetPasswordView',
})

type ViewStatus = 'loading' | 'ready' | 'submitting' | 'success' | 'error'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()

const status = ref<ViewStatus>('loading')
const password = ref('')
const passwordConfirm = ref('')
const passwordError = ref('')
const passwordConfirmError = ref('')
const message = ref('')
const linkedMethods = ref<string[]>([])

// feat-205: the token of the mailed link is taken out of the address before this page is
// shown and kept for it; the query is only what a caller that bypassed the router left.
const token = computed(() => {
    const kept = readUrlToken(route.path)
    if (kept !== '') return kept
    const rawToken = route.query.token
    return typeof rawToken === 'string' ? rawToken.trim() : ''
})

function validateForm(): boolean {
    let isValid = true
    passwordError.value = ''
    passwordConfirmError.value = ''

    const problem = passwordLengthProblem(password.value)
    if (problem !== null) {
        passwordError.value = t(PASSWORD_PROBLEM_MESSAGE_KEY[problem])
        isValid = false
    }

    const confirmProblem = passwordLengthProblem(passwordConfirm.value)
    if (confirmProblem !== null) {
        passwordConfirmError.value = t(PASSWORD_PROBLEM_MESSAGE_KEY[confirmProblem])
        isValid = false
    } else if (password.value !== passwordConfirm.value) {
        passwordConfirmError.value = t('auth.errorPasswordsMismatch')
        isValid = false
    }

    return isValid
}

async function submitResetPassword(): Promise<void> {
    if (status.value === 'submitting') return

    message.value = ''
    if (!validateForm()) return

    status.value = 'submitting'

    const { data, error } = await authApi.resetPassword({
        token: token.value,
        password: password.value,
        passwordConfirm: passwordConfirm.value,
    })

    if (error) {
        const transportCode = error.transportCode
        const reason = hasResponseError(data) && data?.status === 'error' ? data.reason : undefined
        const responseMessage = getResponseMessage(data, t('auth.errorServer'))

        if (transportCode === 0) {
            message.value = responseMessage || t('auth.errorServer')
            status.value = 'ready'
            return
        }

        if (hasErrorCode(data, ErrorCode.BadRequest) && reason === 'passwords_mismatch') {
            message.value = responseMessage || t('auth.errorServer')
            status.value = 'ready'
            return
        }

        status.value = hasErrorCode(data, ErrorCode.BadRequest) ? 'error' : 'ready'
        message.value = hasErrorCode(data, ErrorCode.BadRequest)
            ? responseMessage || t('auth.invalidResetToken')
            : responseMessage || t('auth.errorServer')
        return
    }

    if (hasResponseError(data) || data?.status !== 'success') {
        status.value = 'error'
        message.value = getResponseMessage(data, t('auth.invalidResetToken'))
        return
    }

    // The link is spent: nothing of it stays in the browser.
    clearUrlToken(route.path)
    status.value = 'success'
    message.value = t('auth.resetPasswordSuccess')
    // feat-199: a reset does not remove the linked sign-in methods; say which are still there.
    linkedMethods.value = (data.signInMethods ?? []).map(oauthProviderLabel)
}

function goToLogin(): void {
    void router.push({ name: 'Login' })
}

onMounted(() => {
    if (token.value === '') {
        status.value = 'error'
        message.value = t('auth.invalidResetToken')
        return
    }

    status.value = 'ready'
})
</script>

<template>
    <UiReadingPage v-if="status === 'loading'">
        <p class="reset-password-state" role="status">{{ t('common.loading') }}</p>
    </UiReadingPage>

    <UiReadingPage v-else-if="status === 'success'" :title="t('auth.resetPasswordSuccessTitle')">
        <p>{{ message }}</p>
        <p v-if="linkedMethods.length > 0" data-testid="reset-linked-methods">
            {{
                t('auth.resetPasswordLinkedMethods', {
                    methods: linkedMethods.join(', '),
                })
            }}
        </p>
        <template #actions>
            <UiButton variant="primary" class="reset-password-primary" @click="goToLogin">
                {{ t('emailVerification.goToLogin') }}
            </UiButton>
        </template>
    </UiReadingPage>

    <UiReadingPage v-else-if="status === 'error'" :title="t('auth.resetPasswordTitle')">
        <p>{{ message }}</p>
        <template #actions>
            <UiButton variant="primary" class="reset-password-primary" @click="goToLogin">
                {{ t('emailVerification.goToLogin') }}
            </UiButton>
        </template>
    </UiReadingPage>

    <UiReadingPage v-else :title="t('auth.resetPasswordTitle')">
        <p>{{ t('auth.resetPasswordHelp') }}</p>

        <p v-if="message" class="reset-password-error" role="alert">{{ message }}</p>

        <div class="reset-password-form">
            <UiField
                :label="t('auth.newPassword')"
                :error="passwordError"
                control-id="reset-password"
            >
                <template #default="{ describedBy, invalid }">
                    <UiInput
                        id="reset-password"
                        v-model="password"
                        type="password"
                        autocomplete="new-password"
                        :placeholder="t('auth.passwordPlaceholder')"
                        :disabled="status === 'submitting'"
                        :invalid="invalid"
                        :aria-describedby="describedBy"
                    />
                </template>
            </UiField>
            <UiField
                :label="t('auth.confirmNewPassword')"
                :error="passwordConfirmError"
                control-id="reset-password-confirm"
            >
                <template #default="{ describedBy, invalid }">
                    <UiInput
                        id="reset-password-confirm"
                        v-model="passwordConfirm"
                        type="password"
                        autocomplete="new-password"
                        :placeholder="t('auth.confirmNewPassword')"
                        :disabled="status === 'submitting'"
                        :invalid="invalid"
                        :aria-describedby="describedBy"
                    />
                </template>
            </UiField>
        </div>

        <template #actions>
            <UiButton
                variant="primary"
                class="reset-password-primary"
                :loading="status === 'submitting'"
                @click="submitResetPassword"
            >
                {{
                    status === 'submitting'
                        ? t('auth.settingNewPassword')
                        : t('auth.setNewPassword')
                }}
            </UiButton>
            <UiButton class="reset-password-secondary" @click="goToLogin">
                {{ t('auth.backToLogin') }}
            </UiButton>
        </template>
    </UiReadingPage>
</template>

<style scoped>
/* feat-301 (story 63): a service page in the reading column (UiReadingPage). */
.reset-password-state {
    color: var(--text-secondary);
}

.reset-password-error {
    color: var(--danger-text);
}

.reset-password-form {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    max-width: 26rem;
}
</style>

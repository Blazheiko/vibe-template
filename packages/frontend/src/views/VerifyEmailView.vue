<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { PASSWORD_MAX_LENGTH } from 'shared/limits'
import { authApi, mainApi } from '@/utils/api'
import { clearUrlToken, readUrlToken } from '@/utils/one-time-url-token'
import { getErrorReason } from '@/utils/response-normalizer'
import { useUserStore } from '@/stores/user'
import UiButton from '@/components/ui/UiButton.vue'
import UiField from '@/components/ui/UiField.vue'
import UiInput from '@/components/ui/UiInput.vue'
import UiReadingPage from '@/components/ui/UiReadingPage.vue'

defineOptions({
    name: 'VerifyEmailView',
})

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const userStore = useUserStore()

// `password`: a registration link opened without a session of its account (feat-097) needs
// the account's password; the link stays usable until the right one is entered.
const status = ref<'loading' | 'password' | 'success' | 'error'>('loading')
const message = ref('')
const password = ref('')
const passwordError = ref('')
const isSubmitting = ref(false)

// feat-205: the token of the mailed link is taken out of the address before this page is
// shown and kept for it; the query is only what a caller that bypassed the router left.
const token = computed(() => {
    const kept = readUrlToken(route.path)
    if (kept !== '') return kept
    const rawToken = route.query.token
    return typeof rawToken === 'string' ? rawToken.trim() : ''
})

// The refusals the user can act on; any other error shows the server's message.
const ERROR_MESSAGES: Record<string, () => string> = {
    email_link_wrong_session: () => t('emailVerification.wrongSession'),
    session_revoked: () => t('emailVerification.sessionRevoked'),
}

async function verifyEmail(withPassword?: string): Promise<void> {
    if (token.value === '') {
        status.value = 'error'
        message.value = t('emailVerification.invalid')
        return
    }

    message.value = ''
    passwordError.value = ''
    isSubmitting.value = true
    const { data, error } = await authApi
        .verifyEmail(
            withPassword === undefined
                ? { token: token.value }
                : { token: token.value, password: withPassword },
        )
        .finally(() => {
            isSubmitting.value = false
        })

    if (error) {
        const reason = getErrorReason(data)
        if (reason === 'password_required') {
            status.value = 'password'
            return
        }
        if (reason === 'invalid_password') {
            status.value = 'password'
            passwordError.value = t('emailVerification.passwordIncorrect')
            return
        }
        // A network failure while the password form is open: keep the form for another try.
        if (status.value === 'password' && error.transportCode === 0) {
            passwordError.value = error.message
            return
        }
        const known = reason === undefined ? undefined : ERROR_MESSAGES[reason]
        status.value = 'error'
        message.value = known?.() ?? (error.message || t('emailVerification.invalid'))
        return
    }

    if (data?.status !== 'success') {
        status.value = 'error'
        message.value = data?.message || t('emailVerification.invalid')
        return
    }

    // The link is spent: nothing of it stays in the browser.
    clearUrlToken(route.path)
    status.value = 'success'
    message.value = data.message || t('emailVerification.success')
    password.value = ''

    if (userStore.user) {
        const { data: initData, error: initError } = await mainApi.init()
        if (!initError && initData?.status === 'ok' && initData.user) {
            userStore.setInitUser(initData.user)
        }
    }
}

function submitPassword(): void {
    if (isSubmitting.value) return
    if (password.value === '') {
        passwordError.value = t('emailVerification.passwordEmpty')
        return
    }
    void verifyEmail(password.value)
}

function goToAccount(): void {
    void router.push({ name: 'UserAccount' })
}

function goToLogin(): void {
    void router.push({ name: 'Login' })
}

function handleSuccessAction(): void {
    if (userStore.user) {
        goToAccount()
        return
    }

    goToLogin()
}

onMounted(() => {
    void verifyEmail()
})
</script>

<template>
    <UiReadingPage v-if="status === 'loading'">
        <p class="verify-email-state" role="status">{{ t('emailVerification.loading') }}</p>
    </UiReadingPage>

    <UiReadingPage v-else-if="status === 'password'" :title="t('emailVerification.confirm')">
        <form class="verify-email-form" novalidate @submit.prevent="submitPassword">
            <p>{{ t('emailVerification.passwordPrompt') }}</p>
            <UiField
                :label="t('emailVerification.passwordLabel')"
                :error="passwordError"
                error-id="verify-email-password-error"
                control-id="verify-email-password"
            >
                <template #default="{ describedBy, invalid }">
                    <UiInput
                        id="verify-email-password"
                        v-model="password"
                        type="password"
                        name="password"
                        autocomplete="current-password"
                        :maxlength="PASSWORD_MAX_LENGTH"
                        :invalid="invalid"
                        :aria-describedby="describedBy"
                    />
                </template>
            </UiField>
            <div class="verify-email-actions">
                <UiButton
                    type="submit"
                    variant="primary"
                    class="verify-email-primary"
                    :loading="isSubmitting"
                >
                    {{ t('emailVerification.confirm') }}
                </UiButton>
            </div>
        </form>
    </UiReadingPage>

    <UiReadingPage v-else-if="status === 'success'" :title="t('emailVerification.successTitle')">
        <p>{{ message }}</p>
        <template #actions>
            <UiButton variant="primary" class="verify-email-primary" @click="handleSuccessAction">
                {{
                    userStore.user
                        ? t('emailVerification.openAccount')
                        : t('emailVerification.goToLogin')
                }}
            </UiButton>
        </template>
    </UiReadingPage>

    <UiReadingPage v-else :title="t('emailVerification.errorTitle')">
        <p>{{ message }}</p>
        <template #actions>
            <UiButton variant="primary" class="verify-email-primary" @click="goToLogin">
                {{ t('emailVerification.goToLogin') }}
            </UiButton>
        </template>
    </UiReadingPage>
</template>

<style scoped>
/* feat-301 (story 63): a service page in the reading column (UiReadingPage). */
.verify-email-state {
    color: var(--text-secondary);
}

.verify-email-form {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    max-width: 26rem;
}

.verify-email-form p {
    margin: 0;
}

.verify-email-actions {
    display: flex;
    margin-top: var(--space-2);
}
</style>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import UiInput from '@/components/ui/UiInput.vue'
import type { RegisterPhoneStep } from '@/composables/useRegisterPhone'

// feat-352 (Р2): the code step of the registration by phone, and what follows a confirmation
// whose outcome is not known yet. The state is RegisterForm's (useRegisterPhone); this shows it.
const props = defineProps<{
    step: Exclude<RegisterPhoneStep, 'form'>
    loading: boolean
    codeError: string
    formError: string
    /** When a new code may be asked for, epoch ms; null: at once. */
    resendAvailableAt: number | null
}>()

const emit = defineEmits<{
    confirm: [code: string]
    resend: []
    retry: []
    recheck: []
    back: []
}>()

const { t } = useI18n()

const code = ref('')
const localError = ref('')

// The resend button waits for the backend's resend time; a clock of its own keeps it current.
const now = ref(Date.now())
const clock = setInterval(() => {
    now.value = Date.now()
}, 1000)
onBeforeUnmount(() => {
    clearInterval(clock)
})

const canResend = computed(
    () => props.resendAvailableAt === null || now.value >= props.resendAvailableAt,
)
const resendAt = computed(() =>
    props.resendAvailableAt === null ? '' : new Date(props.resendAvailableAt).toLocaleTimeString(),
)
const asksForCode = computed(() => props.step === 'code' || props.step === 'code-unverified')

function submitCode(): void {
    localError.value = ''
    if (code.value.trim() === '') {
        localError.value = t('auth.errorVerificationCode')
        return
    }
    emit('confirm', code.value)
}

const shownCodeError = computed(() => localError.value || props.codeError)
</script>

<template>
    <div v-if="formError" class="error-message form-error" role="alert">{{ formError }}</div>

    <template v-if="asksForCode">
        <p class="auth-description">{{ t('auth.phoneRegisterConfirmDescription') }}</p>
        <div
            v-if="step === 'code-unverified'"
            class="error-message form-error"
            role="alert"
            data-testid="register-code-unverified"
        >
            {{ t('auth.phoneCodeUnverified') }}
        </div>
        <div class="form-group">
            <label for="register-phone-code">{{ t('auth.verificationCode') }}</label>
            <UiInput
                id="register-phone-code"
                v-model="code"
                type="text"
                inputmode="numeric"
                autocomplete="one-time-code"
                :placeholder="t('auth.verificationCodePlaceholder')"
                :invalid="Boolean(shownCodeError)"
                :aria-describedby="shownCodeError ? 'register-phone-code-error' : undefined"
            />
            <div v-if="shownCodeError" id="register-phone-code-error" class="error-message">
                {{ shownCodeError }}
            </div>
        </div>
        <button class="auth-button" :disabled="loading" @click="submitCode">
            <span v-if="loading">{{ t('auth.verifyingCode') }}</span>
            <span v-else>{{ t('auth.verifyCode') }}</span>
        </button>
        <button
            class="auth-button secondary"
            :disabled="loading || !canResend"
            data-testid="register-resend-code"
            @click="emit('resend')"
        >
            {{ t('auth.sendNewCode') }}
        </button>
        <p v-if="!canResend" class="auth-description">
            {{ t('auth.resendAvailableAt') }}: {{ resendAt }}
        </p>
    </template>

    <template v-else-if="step === 'retry-complete'">
        <p class="auth-description" role="alert">{{ t('auth.phoneRegisterRetry') }}</p>
        <button class="auth-button" :disabled="loading" @click="emit('retry')">
            {{ t('auth.retry') }}
        </button>
    </template>

    <template v-else-if="step === 'check-session'">
        <p class="auth-description" role="alert">{{ t('auth.phoneRegisterUnknown') }}</p>
        <button class="auth-button" :disabled="loading" @click="emit('recheck')">
            {{ t('auth.checkAgain') }}
        </button>
    </template>

    <p v-else class="auth-description" role="alert" data-testid="register-other-account">
        {{ t('auth.phoneRegisterOtherAccount') }}
    </p>

    <p class="auth-switch">
        <a href="#" @click.prevent="emit('back')">{{ t('auth.back') }}</a>
    </p>
</template>

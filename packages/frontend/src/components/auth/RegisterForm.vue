<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { authApi } from '@/utils/api'
import { classifyIdentifier, isInternationalPhone } from '@/utils/auth-identifiers'
import { passwordFieldMessage } from '@/utils/validate-password'
import { useAuthRequest } from '@/composables/useAuthRequest'
import { useCompleteSignIn } from '@/composables/useCompleteSignIn'
import { useRegisterPhone } from '@/composables/useRegisterPhone'
import UiInput from '@/components/ui/UiInput.vue'
import { SIGN_IN_OPTIONS } from './sign-in-options'
import RegisterPhoneCode from './RegisterPhoneCode.vue'

// The one registration form. What is typed in the identifier field decides the
// way: an email registers at once (with strict registration the answer is "check your inbox"),
// a number in the international format gets a code first (useRegisterPhone). Name, password and
// consent are asked once either way; the OAuth buttons are always here.
const props = defineProps<{
    /** The backend sends SMS: a number is offered. Fixed when the modal opened. */
    phoneSms: boolean
}>()

const emit = defineEmits<{
    login: []
    'signed-in': []
    /** 409: an account with this number exists; the modal offers the sign-in with it. */
    'account-exists': [phone: string]
}>()

const { t } = useI18n()
const { runAuthRequest, failureMessage } = useAuthRequest()
const completeSignIn = useCompleteSignIn(() => {
    emit('signed-in')
})

const identifier = ref('')
const name = ref('')
const password = ref('')
const passwordConfirm = ref('')
const agree = ref(false)

const emailError = ref('')
const identifierError = ref('')
const nameError = ref('')
const passwordError = ref('')
const passwordConfirmError = ref('')
const showAgreementError = ref(false)
const isEmailLoading = ref(false)

const phone = useRegisterPhone({
    start: (body) => authApi.registerPhoneStart(body),
    confirm: (body) => authApi.registerPhoneConfirm(body),
    complete: (body) => authApi.registerPhoneComplete(body),
    session: () => authApi.sessionCheck(),
    now: () => Date.now(),
    onSignedIn: (user) => {
        completeSignIn(user)
    },
    onAccountExists: (number) => {
        emit('account-exists', number)
    },
})

// An answer to a request of this form after it is gone (the modal closed or opened again)
// changes nothing and opens nothing.
let alive = true
onBeforeUnmount(() => {
    alive = false
    phone.reset()
})

const kind = computed(() => {
    const value = classifyIdentifier(identifier.value)
    return value === 'phone' && !props.phoneSms ? 'invalid' : value
})
const sendsCode = computed(() => kind.value === 'phone')
const loading = computed(() => isEmailLoading.value || phone.loading.value)
const formError = computed(() => emailError.value || phone.formError.value)
const shownNameError = computed(() => nameError.value || (phone.fieldErrors.value.name ?? ''))
const shownPasswordError = computed(
    () => passwordError.value || (phone.fieldErrors.value.password ?? ''),
)

function validate(): boolean {
    let ok = true
    identifierError.value = ''
    nameError.value = ''
    passwordError.value = ''
    passwordConfirmError.value = ''
    showAgreementError.value = false

    if (name.value.trim() === '') {
        nameError.value = t('auth.errorName')
        ok = false
    }

    const value = identifier.value.trim()
    if (value === '') {
        identifierError.value = props.phoneSms ? t('auth.errorIdentifier') : t('auth.errorEmail')
        ok = false
    } else if (kind.value === 'invalid') {
        identifierError.value = props.phoneSms
            ? t('auth.errorIdentifierInvalid')
            : t('auth.errorEmailInvalid')
        ok = false
    } else if (kind.value === 'phone' && !isInternationalPhone(value)) {
        identifierError.value = t('auth.phoneInternationalHint')
        ok = false
    }

    passwordError.value = passwordFieldMessage(password.value, t)
    if (passwordError.value !== '') ok = false

    if (password.value !== passwordConfirm.value) {
        passwordConfirmError.value = t('auth.errorPasswordsMismatch')
        ok = false
    }

    if (!agree.value) {
        showAgreementError.value = true
        ok = false
    }

    return ok
}

async function registerByEmail(): Promise<void> {
    await runAuthRequest(isEmailLoading, emailError, 'Email registration', async () => {
        const { data, error } = await authApi.registerEmail({
            name: name.value.trim(),
            email: identifier.value.trim(),
            password: password.value,
        })
        if (!alive) return

        const failure = failureMessage(data, error)
        if (failure !== null) {
            emailError.value = failure
            return
        }

        if (data?.status === 'success' && data.user) {
            completeSignIn(data.user)
            return
        }

        if (data?.status === 'success' && data.message) {
            emailError.value = data.message
            return
        }

        emailError.value = t('auth.errorServer')
    })
}

async function handleSubmit(): Promise<void> {
    emailError.value = ''
    if (!validate()) return

    if (kind.value === 'email') {
        await registerByEmail()
        return
    }

    await phone.submit({
        phone: identifier.value,
        name: name.value,
        password: password.value,
    })
}

function handleSocialAuth(url: string): void {
    if (!agree.value) {
        showAgreementError.value = true
        return
    }

    window.location.href = url
}
</script>

<template>
    <RegisterPhoneCode
        v-if="phone.step.value !== 'form'"
        :step="phone.step.value"
        :loading="phone.loading.value"
        :code-error="phone.codeError.value"
        :form-error="phone.formError.value"
        :resend-available-at="phone.resendAvailableAt.value"
        @confirm="phone.confirmCode"
        @resend="phone.resendCode"
        @retry="phone.retryComplete"
        @recheck="phone.recheckSession"
        @back="phone.back"
    />

    <!-- v-show: going back from the code keeps what was typed. -->
    <div v-show="phone.step.value === 'form'" class="register-form">
        <div v-if="formError" class="error-message form-error" role="alert">{{ formError }}</div>
        <div class="form-group">
            <label for="register-identifier">
                {{ phoneSms ? t('auth.identifier') : t('auth.email') }}
            </label>
            <UiInput
                id="register-identifier"
                v-model="identifier"
                :type="phoneSms ? 'text' : 'email'"
                :placeholder="
                    phoneSms ? t('auth.identifierPlaceholder') : t('auth.emailPlaceholder')
                "
                :autocomplete="phoneSms ? 'username' : 'email'"
                :invalid="Boolean(identifierError)"
                :aria-describedby="identifierError ? 'register-identifier-error' : undefined"
            />
            <div v-if="identifierError" id="register-identifier-error" class="error-message">
                {{ identifierError }}
            </div>
        </div>
        <div class="form-group">
            <label for="register-name">{{ t('auth.name') }}</label>
            <UiInput
                id="register-name"
                v-model="name"
                type="text"
                :placeholder="t('auth.namePlaceholder')"
                autocomplete="name"
                :invalid="Boolean(shownNameError)"
                :aria-describedby="shownNameError ? 'register-name-error' : undefined"
            />
            <div v-if="shownNameError" id="register-name-error" class="error-message">
                {{ shownNameError }}
            </div>
        </div>
        <div class="form-group">
            <label for="register-password">{{ t('auth.password') }}</label>
            <UiInput
                id="register-password"
                v-model="password"
                type="password"
                :placeholder="t('auth.passwordPlaceholder')"
                autocomplete="new-password"
                :invalid="Boolean(shownPasswordError)"
                :aria-describedby="shownPasswordError ? 'register-password-error' : undefined"
            />
            <div v-if="shownPasswordError" id="register-password-error" class="error-message">
                {{ shownPasswordError }}
            </div>
        </div>
        <div class="form-group">
            <label for="register-password-confirm">{{ t('auth.confirmPassword') }}</label>
            <UiInput
                id="register-password-confirm"
                v-model="passwordConfirm"
                type="password"
                :placeholder="t('auth.confirmNewPassword')"
                autocomplete="new-password"
                :invalid="Boolean(passwordConfirmError)"
                :aria-describedby="
                    passwordConfirmError ? 'register-password-confirm-error' : undefined
                "
            />
            <div
                v-if="passwordConfirmError"
                id="register-password-confirm-error"
                class="error-message"
            >
                {{ passwordConfirmError }}
            </div>
        </div>
        <div class="form-group terms-agreement" :class="{ 'has-error': showAgreementError }">
            <label class="checkbox-container">
                <input type="checkbox" v-model="agree" />
                {{ t('auth.termsAgreeText') }}
            </label>
            <p class="error-message" v-if="showAgreementError">
                {{ t('auth.errorTerms') }}
            </p>
        </div>
        <button class="auth-button" :disabled="loading" @click="handleSubmit">
            {{ sendsCode ? t('auth.sendVerificationCode') : t('auth.createAccount') }}
        </button>
        <component
            :is="option"
            v-for="(option, index) in SIGN_IN_OPTIONS"
            :key="index"
            intercept-click
            @select="handleSocialAuth"
        />
        <p class="auth-switch">
            {{ t('auth.alreadyHaveAccount') }}
            <a href="#" @click.prevent="emit('login')">{{ t('auth.signIn') }}</a>
        </p>
    </div>
</template>

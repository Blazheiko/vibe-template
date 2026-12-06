<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AuthModalShell from './auth/AuthModalShell.vue'
import ForgotPasswordFlow from './auth/ForgotPasswordFlow.vue'
import LoginForm from './auth/LoginForm.vue'
import RegisterForm from './auth/RegisterForm.vue'
import UiSkeleton from './ui/UiSkeleton.vue'
import { useAuthMethods } from '@/composables/useAuthMethods'

// The two auth modals (sign in, create an account) and what is shared between their steps. Each
// step is a component of its own in ./auth; this one decides which is shown, keeps what must
// survive a change of step (the typed identifier and password), and starts a step afresh when
// a modal is opened, closed or switched.
const { t } = useI18n()

const props = defineProps({
    showLogin: {
        type: Boolean,
        default: false,
    },
    showRegister: {
        type: Boolean,
        default: false,
    },
})

const emit = defineEmits(['close', 'show-login', 'show-register', 'auth-success'])

type ForgotStep = 'email' | 'phone' | 'sent'
type RegisterMode = 'loading' | 'form'

// feat-351 (Р1): phone registration sends a code, so it is offered only with an SMS provider.
// A modal opened before the answer (a direct /register) waits for it a short while, then shows
// the form; once shown, the form is not switched by a later answer (what is typed stays), the
// next opening uses it. feat-352 (Р2): one form, the way follows what is typed.
const REGISTER_MODE_WINDOW_MS = 1500
const authMethods = useAuthMethods()
// Whether the shown registration form offers a number: read when the form appears.
const registerPhoneSms = ref(false)
// feat-352: a registration that found the number taken opens the sign-in with it.
let loginPrefill: { identifier: string; notice: string } | null = null

const loginView = ref<'login' | 'forgot'>('login')
const forgotStep = ref<ForgotStep>('email')
const loginIdentifier = ref('')
const loginPassword = ref('')
const loginNotice = ref('')
// What the forgot-password step starts from: the identifier as it was typed when it was opened.
const forgotStart = ref('')
// Bumped to throw away what a step holds: a changed key mounts the step again, empty.
const loginEpoch = ref(0)
const registerEpoch = ref(0)

const registerMode = ref<RegisterMode>('loading')
// Bumped by every choice of the mode: the wait of an older one ends without effect.
let registerModeChoice = 0

function chooseRegisterMode(): void {
    registerModeChoice += 1
    const choice = registerModeChoice
    const known = authMethods.status.value
    const showForm = (): void => {
        registerPhoneSms.value = authMethods.methods.value.phoneSms
        registerMode.value = 'form'
    }
    if (known === 'ready' || known === 'failed') {
        showForm()
        return
    }
    registerMode.value = 'loading'
    void authMethods.whenSettled(REGISTER_MODE_WINDOW_MS).then(() => {
        if (choice === registerModeChoice) showForm()
    })
}

// The modal may be mounted already open (a direct /register): no watcher change announces it.
chooseRegisterMode()

const loginTitle = computed(() => {
    if (loginView.value === 'login') return t('auth.signIn')
    if (forgotStep.value === 'phone') return t('auth.phoneRecoveryTitle')
    if (forgotStep.value === 'sent') return t('auth.resetLinkSent')
    return t('auth.resetPasswordTitle')
})

function clearLoginState(): void {
    loginView.value = 'login'
    forgotStep.value = 'email'
    loginIdentifier.value = ''
    loginPassword.value = ''
    loginNotice.value = ''
    forgotStart.value = ''
    if (loginPrefill !== null) {
        loginIdentifier.value = loginPrefill.identifier
        loginNotice.value = loginPrefill.notice
        loginPrefill = null
    }
    loginEpoch.value += 1
}

function clearRegisterState(): void {
    chooseRegisterMode()
    registerEpoch.value += 1
}

function closeLoginModal(): void {
    clearLoginState()
    emit('close')
}

function closeRegisterModal(): void {
    clearRegisterState()
    emit('close')
}

function switchToRegister(): void {
    clearLoginState()
    clearRegisterState()
    emit('show-register')
}

function switchToLogin(): void {
    clearRegisterState()
    emit('show-login')
}

// feat-352 (Р2): the number is registered already (409): the sign-in, with the number in it.
function switchToLoginWithPhone(phone: string): void {
    loginPrefill = { identifier: phone, notice: t('auth.phoneAccountExists') }
    switchToLogin()
}

function showForgotPasswordStep(): void {
    forgotStart.value = loginIdentifier.value.trim()
    forgotStep.value = 'email'
    loginView.value = 'forgot'
}

function backToLoginStep(): void {
    loginNotice.value = ''
    loginView.value = 'login'
}

// The password was set by SMS code: back to sign-in with a note, and nothing typed there.
function onPhonePasswordReset(): void {
    loginIdentifier.value = ''
    loginPassword.value = ''
    loginNotice.value = t('auth.phoneRecoveryResetSuccess')
    loginView.value = 'login'
}

// The same two announcements, in the same order, whichever form signed the user in.
function finishSignIn(): void {
    emit('close')
    emit('auth-success')
}

watch(
    () => props.showLogin,
    (visible) => {
        if (visible) {
            clearLoginState()
        }
    },
)

watch(
    () => props.showRegister,
    (visible) => {
        if (visible) {
            clearRegisterState()
        }
    },
)
</script>

<template>
    <AuthModalShell :show="props.showLogin" :title="loginTitle" @close="closeLoginModal">
        <LoginForm
            v-if="loginView === 'login'"
            :key="loginEpoch"
            :active="props.showLogin"
            v-model:identifier="loginIdentifier"
            v-model:password="loginPassword"
            :notice="loginNotice"
            @forgot="showForgotPasswordStep"
            @register="switchToRegister"
            @signed-in="finishSignIn"
        />
        <ForgotPasswordFlow
            v-else
            :key="loginEpoch"
            v-model:step="forgotStep"
            :identifier="forgotStart"
            @back="backToLoginStep"
            @reset-success="onPhonePasswordReset"
        />
    </AuthModalShell>

    <AuthModalShell
        :show="props.showRegister"
        :title="t('auth.createAccount')"
        @close="closeRegisterModal"
    >
        <div
            v-if="registerMode === 'loading'"
            class="auth-loading"
            role="status"
            aria-busy="true"
            data-testid="register-loading"
        >
            <span class="visually-hidden">{{ t('common.loading') }}</span>
            <UiSkeleton shape="line" width="80%" />
            <UiSkeleton shape="block" />
            <UiSkeleton shape="block" />
        </div>

        <RegisterForm
            v-else
            :key="registerEpoch"
            :phone-sms="registerPhoneSms"
            @login="switchToLogin"
            @signed-in="finishSignIn"
            @account-exists="switchToLoginWithPhone"
        />
    </AuthModalShell>
</template>

<style src="../assets/auth-forms.css"></style>

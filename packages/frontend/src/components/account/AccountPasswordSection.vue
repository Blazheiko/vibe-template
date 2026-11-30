<script setup lang="ts">
// feat-286: the new password of the account page.
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AccountSection from './AccountSection.vue'
import UiInput from '@/components/ui/UiInput.vue'
import UiField from '@/components/ui/UiField.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { withReauth } from '@/composables/useReauth'
import { useSignInAgain } from '@/composables/useSignInAgain'
import { useWebSocketConnection } from '@/composables/useWebSocketConnection'
import { authApi } from '@/utils/api'
import { useEventBus } from '@/utils/event-bus'
import { getResponseMessage, hasResponseError } from '@/utils/response-normalizer'
import { passwordLengthProblem } from '@/utils/validate-password'

const { t } = useI18n()
const eventBus = useEventBus()
const { websocketOpen, suspendReconnect, resumeReconnect } = useWebSocketConnection()
const signInAgain = useSignInAgain()

const newPassword = ref('')
const confirmPassword = ref('')
const isChangingPassword = ref(false)
const passwordMessage = ref('')

async function changePassword(): Promise<void> {
    passwordMessage.value = ''

    if (passwordLengthProblem(newPassword.value) !== null) {
        passwordMessage.value = t('account.security.errorNewPasswordLength')
        return
    }

    if (newPassword.value !== confirmPassword.value) {
        passwordMessage.value = t('account.security.errorMismatch')
        return
    }

    isChangingPassword.value = true
    // feat-221: the server closes the sockets of the old session (4001) before its answer
    // brings the renewed one. A token refresh started by that close would go out with the old
    // cookie, get 401 and sign the user out; it waits for the answer instead.
    suspendReconnect()
    try {
        // feat-245 (Р3): no password field: a step-up (ReauthDialog) confirms it is the user.
        const outcome = await withReauth(() =>
            authApi.changePassword({ newPassword: newPassword.value }),
        )
        if (outcome.signInAgain) {
            await signInAgain()
            return
        }
        const { data, error } = outcome.response
        if (error || hasResponseError(data) || data?.status !== 'success') {
            passwordMessage.value = getResponseMessage(
                data,
                error?.message ?? t('account.security.errorUpdate'),
            )
            return
        }

        // The password change renewed the session: the open WebSocket belonged to
        // the deleted one, so reconnect with the new token before anything else uses it.
        if (data.sessionRenewed && data.wsUrl && data.wsToken) {
            websocketOpen(data.wsUrl, data.wsToken)
        } else if (!data.sessionRenewed) {
            // Password changed, session not renewed: re-read the session (it may be
            // gone, then the app goes to the login page).
            eventBus.emit('init_app')
        }

        passwordMessage.value = t('account.security.successUpdate')
        newPassword.value = ''
        confirmPassword.value = ''
    } finally {
        // After websocketOpen: a refresh held back for the old socket is dropped by it. On a
        // failure the held-back refresh runs now, with whatever session the browser has.
        resumeReconnect()
        isChangingPassword.value = false
    }
}
</script>

<template>
    <AccountSection
        id="password"
        :title="t('account.security.title')"
        :description="t('account.sections.password')"
    >
        <div class="form-grid">
            <UiField class="field" :label="t('account.security.newPassword')">
                <UiInput
                    v-model="newPassword"
                    type="password"
                    name="new-password"
                    autocomplete="new-password"
                />
            </UiField>
            <UiField class="field" :label="t('account.security.confirmPassword')">
                <UiInput
                    v-model="confirmPassword"
                    type="password"
                    name="confirm-password"
                    autocomplete="new-password"
                />
            </UiField>
        </div>
        <UiButton variant="primary" :loading="isChangingPassword" @click="changePassword">
            {{ t('account.security.updatePassword') }}
        </UiButton>
        <p v-if="passwordMessage" class="form-message">{{ passwordMessage }}</p>
    </AccountSection>
</template>

<style scoped src="./account-sections.css"></style>

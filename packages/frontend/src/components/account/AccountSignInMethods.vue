<script setup lang="ts">
// feat-286: the OAuth identities linked to the account, each of which can be removed.
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AccountSection from './AccountSection.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { withReauth } from '@/composables/useReauth'
import { useSignInAgain } from '@/composables/useSignInAgain'
import { useDateFormat } from '@/composables/useDateFormat'
import { authApi } from '@/utils/api'
import { oauthProviderLabel } from '@/utils/oauth-provider-label'
import { getErrorReason, getResponseMessage, hasResponseError } from '@/utils/response-normalizer'

const { t } = useI18n()
const { formatDate } = useDateFormat()
const signInAgain = useSignInAgain()

// feat-199: the OAuth identities linked to the account. Each of them signs in whatever happens
// to the password, so the owner sees them here and can remove one. An account with a password
// confirms with it; one without must have signed in recently and keeps its last method.
interface SignInMethod {
    id: string
    provider: string
    name: string | null
    linkedAt: string
}
const signInMethods = ref<SignInMethod[]>([])

const signInMethodsLoaded = ref(false)
const accountHasPassword = ref(false)
const unlinkingId = ref<string | null>(null)
const signInMethodsMessage = ref('')

const UNLINK_ERRORS = new Map<string, string>([
    ['last_sign_in_method', 'account.signInMethods.errorLastMethod'],
])

async function loadSignInMethods(): Promise<void> {
    const { data, error } = await authApi.signInMethods()
    if (error || hasResponseError(data) || data?.status !== 'success') {
        signInMethodsMessage.value = getResponseMessage(
            data,
            error?.message ?? t('account.signInMethods.errorLoad'),
        )
        return
    }
    signInMethods.value = data.methods
    accountHasPassword.value = data.hasPassword
    signInMethodsLoaded.value = true
}

async function unlinkSignInMethod(method: SignInMethod): Promise<void> {
    signInMethodsMessage.value = ''
    unlinkingId.value = method.id
    try {
        const outcome = await withReauth(() => authApi.unlinkSignInMethod({ id: method.id }))
        if (outcome.signInAgain) {
            await signInAgain()
            return
        }
        const { data, error } = outcome.response
        if (error || hasResponseError(data) || data?.status !== 'success') {
            const known = UNLINK_ERRORS.get(getErrorReason(data) ?? '')
            signInMethodsMessage.value =
                known !== undefined
                    ? t(known)
                    : getResponseMessage(
                          data,
                          error?.message ?? t('account.signInMethods.errorUnlink'),
                      )
            return
        }
        signInMethodsMessage.value = t('account.signInMethods.unlinked', {
            provider: oauthProviderLabel(method.provider),
        })
        await loadSignInMethods()
    } finally {
        unlinkingId.value = null
    }
}

// The account page renders this section only outside a recovery session (feat-245, Р8).
onMounted(() => {
    void loadSignInMethods()
})
</script>

<template>
    <AccountSection
        id="sign-in-methods"
        :title="t('account.signInMethods.title')"
        :description="t('account.signInMethods.help')"
        data-testid="sign-in-methods"
        :busy="!signInMethodsLoaded && signInMethodsMessage === ''"
    >
        <p v-if="signInMethodsLoaded && signInMethods.length === 0" class="form-message">
            {{ t('account.signInMethods.empty') }}
        </p>
        <ul v-if="signInMethods.length > 0" class="sign-in-methods">
            <li
                v-for="method in signInMethods"
                :key="method.id"
                class="sign-in-method"
                :data-provider="method.provider"
            >
                <span class="sign-in-method-name">
                    <strong>{{ oauthProviderLabel(method.provider) }}</strong>
                    <span v-if="method.name"> · {{ method.name }}</span>
                </span>
                <span class="sign-in-method-date">
                    {{
                        t('account.signInMethods.linkedAt', {
                            date: formatDate(method.linkedAt),
                        })
                    }}
                </span>
                <UiButton
                    variant="secondary"
                    :disabled="unlinkingId !== null"
                    @click="unlinkSignInMethod(method)"
                >
                    {{ t('account.signInMethods.unlink') }}
                </UiButton>
            </li>
        </ul>
        <p v-if="signInMethodsMessage" class="form-message" role="status">
            {{ signInMethodsMessage }}
        </p>
    </AccountSection>
</template>

<style scoped src="./account-sections.css"></style>

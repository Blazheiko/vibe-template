<script setup lang="ts">
// Linking a phone or an email to the account.
import { ref } from 'vue'
import { useAuthMethods } from '@/composables/useAuthMethods'
import { useI18n } from 'vue-i18n'
import AccountSection from './AccountSection.vue'
import UiInput from '@/components/ui/UiInput.vue'
import UiField from '@/components/ui/UiField.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { withReauth } from '@/composables/useReauth'
import { useSignInAgain } from '@/composables/useSignInAgain'
import { useUserStore } from '@/stores/user'
import { authApi } from '@/endpoints'
import { getResponseMessage, hasResponseError } from '@/utils/response-normalizer'

const { t } = useI18n()
const userStore = useUserStore()
const signInAgain = useSignInAgain()

// Linking a phone sends a code, so it needs the backend's SMS provider.
const { methods: authMethods } = useAuthMethods()

const linkPhone = ref('')
const linkPhoneCountry = ref('')
const linkPhoneCode = ref('')
const linkPhoneChallengeId = ref('')
const linkPhoneStep = ref<'start' | 'confirm'>('start')
const linkPhoneMessage = ref('')
const isLinkingPhone = ref(false)

const linkEmail = ref('')
const linkEmailMessage = ref('')
const isLinkingEmail = ref(false)

async function startPhoneLink(): Promise<void> {
    linkPhoneMessage.value = ''
    if (linkPhone.value.trim() === '') {
        linkPhoneMessage.value = t('account.contactMethods.linkPhoneValidation')
        return
    }

    isLinkingPhone.value = true
    try {
        const defaultCountry = linkPhoneCountry.value.trim()
        const outcome = await withReauth(() =>
            authApi.startPhoneLink({
                phone: linkPhone.value.trim(),
                ...(defaultCountry === '' ? {} : { defaultCountry }),
            }),
        )
        if (outcome.signInAgain) {
            await signInAgain()
            return
        }
        const { data, error } = outcome.response

        if (error || hasResponseError(data) || data?.status !== 'success') {
            linkPhoneMessage.value = getResponseMessage(
                data,
                error?.message ?? t('account.contactMethods.linkPhoneError'),
            )
            return
        }

        linkPhoneChallengeId.value = data.challengeId
        linkPhoneStep.value = 'confirm'
        linkPhoneMessage.value = t('account.contactMethods.linkPhoneCodeSent')
    } finally {
        isLinkingPhone.value = false
    }
}

async function confirmPhoneLink(): Promise<void> {
    linkPhoneMessage.value = ''
    if (linkPhoneChallengeId.value === '' || linkPhoneCode.value.trim() === '') {
        linkPhoneMessage.value = t('account.contactMethods.linkPhoneCodeValidation')
        return
    }

    isLinkingPhone.value = true
    try {
        const { data, error } = await authApi.confirmPhoneLink({
            challengeId: linkPhoneChallengeId.value,
            code: linkPhoneCode.value.trim(),
        })

        if (error || hasResponseError(data) || data?.status !== 'success') {
            linkPhoneMessage.value = getResponseMessage(
                data,
                error?.message ?? t('account.contactMethods.linkPhoneError'),
            )
            return
        }

        if (data.user && userStore.user) {
            userStore.setUser({ ...userStore.user, ...data.user })
        }

        linkPhoneMessage.value = data.message || t('account.contactMethods.linkPhoneSuccess')
        linkPhone.value = ''
        linkPhoneCountry.value = ''
        linkPhoneCode.value = ''
        linkPhoneChallengeId.value = ''
        linkPhoneStep.value = 'start'
    } finally {
        isLinkingPhone.value = false
    }
}

async function startEmailLink(): Promise<void> {
    linkEmailMessage.value = ''
    if (linkEmail.value.trim() === '') {
        linkEmailMessage.value = t('account.contactMethods.linkEmailValidation')
        return
    }

    isLinkingEmail.value = true
    try {
        const outcome = await withReauth(() =>
            authApi.startEmailLink({ email: linkEmail.value.trim() }),
        )
        if (outcome.signInAgain) {
            await signInAgain()
            return
        }
        const { data, error } = outcome.response

        linkEmailMessage.value = getResponseMessage(
            data ?? error,
            error?.message ?? t('account.contactMethods.linkEmailSuccess'),
        )
        if (!error) {
            linkEmail.value = ''
        }
    } finally {
        isLinkingEmail.value = false
    }
}
</script>

<template>
    <AccountSection
        id="contacts"
        :title="t('account.contactMethods.title')"
        :description="t('account.sections.contacts')"
    >
        <template v-if="authMethods.phoneSms">
            <div class="form-grid">
                <UiField class="field" :label="t('account.contactMethods.phone')">
                    <UiInput v-model="linkPhone" type="tel" name="phone" autocomplete="tel" />
                </UiField>
                <UiField class="field" :label="t('account.contactMethods.country')">
                    <UiInput
                        v-model="linkPhoneCountry"
                        name="phone-country"
                        autocomplete="country"
                        placeholder="US"
                    />
                </UiField>
                <UiField
                    v-if="linkPhoneStep === 'confirm'"
                    class="field"
                    :label="t('account.contactMethods.code')"
                >
                    <UiInput
                        v-model="linkPhoneCode"
                        name="phone-code"
                        autocomplete="one-time-code"
                        inputmode="numeric"
                    />
                </UiField>
            </div>
            <UiButton
                variant="primary"
                :disabled="isLinkingPhone"
                @click="linkPhoneStep === 'start' ? startPhoneLink() : confirmPhoneLink()"
            >
                {{
                    linkPhoneStep === 'start'
                        ? t('account.contactMethods.linkPhone')
                        : t('account.contactMethods.confirmPhone')
                }}
            </UiButton>
            <p v-if="linkPhoneMessage" class="form-message">{{ linkPhoneMessage }}</p>
        </template>

        <div class="form-grid form-grid--spaced">
            <UiField class="field" :label="t('account.contactMethods.email')">
                <UiInput v-model="linkEmail" type="email" name="email" autocomplete="email" />
            </UiField>
        </div>
        <UiButton variant="secondary" :disabled="isLinkingEmail" @click="startEmailLink">
            {{ t('account.contactMethods.linkEmail') }}
        </UiButton>
        <p v-if="linkEmailMessage" class="form-message">{{ linkEmailMessage }}</p>
    </AccountSection>
</template>

<style scoped src="./account-sections.css"></style>

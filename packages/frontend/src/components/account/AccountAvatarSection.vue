<script setup lang="ts">
// feat-286: the head of the account page — the avatar (choose, crop, delete), who the account
// is, and the email that still waits for a confirmation. feat-298 (story 59): a 72px avatar, the
// name as the page's h1 and the email's state as a badge next to its action.
import { computed, defineAsyncComponent, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import { useUserStore } from '@/stores/user'
import { avatarApi, authApi } from '@/utils/api'
import { buildAvatarUrl } from '@/utils/avatar-url'
import { getErrorReason, getResponseMessage } from '@/utils/response-normalizer'

// feat-278: the cropper (vue-advanced-cropper) loads when the editor first opens.
const AvatarEditorModal = defineAsyncComponent(() => import('@/components/AvatarEditorModal.vue'))

const { t } = useI18n()
const userStore = useUserStore()
const user = computed(() => userStore.user)

const fileInput = ref<HTMLInputElement | null>(null)
const showAvatarEditor = ref(false)
const selectedFile = ref<Blob | null>(null)
const avatarUrl = computed(() => buildAvatarUrl(user.value?.avatar))

// feat-283: a rejected file is explained next to the avatar, not in a blocking alert.
const avatarError = ref('')
const avatarErrorId = useId()

// feat-097: an account created through GitHub, GitLab or Facebook gets no email until its owner
// opens the link mailed to the provider's address. Such an account has neither an email nor a
// phone (a phone-only account has a phone, and linking a phone needs a password it lacks).
const awaitsEmailConfirmation = computed(
    () => user.value !== null && !user.value.email && !user.value.phone,
)
const pendingEmailMessage = ref('')
const isResendingPendingEmail = ref(false)
// feat-286: the answer to "resend the verification email" is shown here, next to its button
// (it used to appear under the password form).
const verificationMessage = ref('')

function openFileInput(): void {
    fileInput.value?.click()
}

function handleFileSelect(event: Event): void {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return

    avatarError.value = ''
    if (file.size > 10 * 1024 * 1024) {
        avatarError.value = t('account.avatar.errorFileSize')
        input.value = ''
        return
    }

    if (!file.type.startsWith('image/')) {
        avatarError.value = t('account.avatar.errorFileType')
        input.value = ''
        return
    }

    selectedFile.value = file
    showAvatarEditor.value = true
    input.value = ''
}

async function handleAvatarSave(blob: Blob): Promise<void> {
    showAvatarEditor.value = false
    selectedFile.value = null

    const { data, error } = await avatarApi.upload(blob)
    if (error) {
        console.error('Failed to upload avatar:', error)
        return
    }

    const currentUser = userStore.user
    if (data?.status === 'ok' && data.user && currentUser !== null) {
        userStore.setUser({
            ...currentUser,
            avatar: data.user.avatar ?? null,
        })
    }
}

function handleAvatarCancel(): void {
    showAvatarEditor.value = false
    selectedFile.value = null
}

async function deleteAvatar(): Promise<void> {
    const { data, error } = await avatarApi.delete()
    if (error) {
        console.error('Failed to delete avatar:', error)
        return
    }

    const currentUser = userStore.user
    if (data?.status === 'ok' && data.user && currentUser !== null) {
        userStore.setUser({
            ...currentUser,
            avatar: null,
        })
    }
}

async function resendVerificationEmail(): Promise<void> {
    const { data, error } = await authApi.resendVerificationEmail()
    verificationMessage.value = getResponseMessage(
        data ?? error,
        error?.message ?? t('account.emailVerification.success'),
    )
}

async function resendPendingEmailLink(): Promise<void> {
    if (isResendingPendingEmail.value) return
    isResendingPendingEmail.value = true
    pendingEmailMessage.value = ''
    try {
        const { data, error } = await authApi.resendOAuthEmailLink()
        if (!error && data?.status === 'success') {
            pendingEmailMessage.value = t('account.emailVerification.pendingSent')
            return
        }
        if (getErrorReason(data) === 'no_pending_email') {
            pendingEmailMessage.value = t('account.emailVerification.noPendingEmail')
            return
        }
        if (error?.transportCode === 409) {
            pendingEmailMessage.value = t('account.emailVerification.pendingConflict')
            return
        }
        pendingEmailMessage.value = getResponseMessage(data, error?.message ?? '')
    } finally {
        isResendingPendingEmail.value = false
    }
}
</script>

<template>
    <section class="account-profile" data-testid="account-profile">
        <UiPageHeader class="account-profile__header" :title="user?.name || 'Account'">
            <template #leading>
                <button
                    class="avatar-button"
                    type="button"
                    :aria-describedby="avatarError ? avatarErrorId : undefined"
                    @click="openFileInput"
                >
                    <img v-if="avatarUrl" :src="avatarUrl" alt="Avatar" class="avatar-image" />
                    <span v-else class="avatar-fallback">{{ user?.name?.charAt(0) || 'U' }}</span>
                </button>
            </template>
            <template #subtitle>
                <span class="account-profile__contact">{{ user?.email || user?.phone }}</span>
                <span v-if="user?.email" class="account-profile__status" data-testid="email-status">
                    <UiBadge v-if="user.emailVerified" tone="success">
                        {{ t('account.emailVerification.verified') }}
                    </UiBadge>
                    <template v-else>
                        <UiBadge tone="warning">
                            {{ t('account.emailVerification.notVerified') }}
                        </UiBadge>
                        <UiButton variant="ghost" size="sm" @click="resendVerificationEmail">
                            {{ t('account.emailVerification.resend') }}
                        </UiButton>
                    </template>
                </span>
            </template>
            <template v-if="avatarUrl" #actions>
                <UiButton variant="secondary" @click="deleteAvatar">
                    {{ t('account.avatar.delete') }}
                </UiButton>
            </template>
        </UiPageHeader>
        <input
            ref="fileInput"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            class="file-input-hidden"
            @change="handleFileSelect"
        />
        <p
            v-if="avatarError"
            :id="avatarErrorId"
            class="field-error"
            role="alert"
            data-testid="avatar-error"
        >
            {{ avatarError }}
        </p>
        <p v-if="verificationMessage" class="form-message" role="status">
            {{ verificationMessage }}
        </p>
        <div v-if="awaitsEmailConfirmation" class="pending-email">
            <UiBadge tone="warning">{{ t('account.emailVerification.notVerified') }}</UiBadge>
            <span>{{ t('account.emailVerification.pending') }}</span>
            <UiButton
                variant="ghost"
                size="sm"
                :disabled="isResendingPendingEmail"
                @click="resendPendingEmailLink"
            >
                {{ t('account.emailVerification.resendPending') }}
            </UiButton>
        </div>
        <p v-if="pendingEmailMessage" class="form-message" role="status">
            {{ pendingEmailMessage }}
        </p>

        <AvatarEditorModal
            v-if="showAvatarEditor && selectedFile"
            :image-file="selectedFile"
            @save="handleAvatarSave"
            @cancel="handleAvatarCancel"
        />
    </section>
</template>

<style scoped>
.account-profile {
    display: grid;
    gap: var(--space-2);
    margin-bottom: var(--space-8);
}

.account-profile__header {
    margin-bottom: 0;
}

.avatar-button {
    display: block;
    width: 72px;
    height: 72px;
    padding: 0;
    overflow: hidden;
    border: 0;
    border-radius: 50%;
    background: var(--accent-color);
    color: var(--on-accent);
    cursor: pointer;
}

.avatar-button:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

.avatar-image,
.avatar-fallback {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    object-fit: cover;
    font-size: var(--font-size-2xl);
    font-weight: var(--font-weight-semibold);
}

.account-profile__contact {
    display: block;
    overflow-wrap: anywhere;
}

/* The email's state on a line of its own: the badge, then its action. */
.account-profile__status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    margin-top: var(--space-1);
}

.account-profile__status :deep(.ui-button--ghost) {
    margin-left: calc(-1 * var(--space-1));
}

.pending-email {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-primary);
    font-size: var(--font-size-sm);
}

.form-message {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--font-size-sm);
}

.field-error {
    margin: 0;
    color: var(--danger-text);
    font-size: var(--font-size-sm);
}

.file-input-hidden {
    display: none;
}
</style>

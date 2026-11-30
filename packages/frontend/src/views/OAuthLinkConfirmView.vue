<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { authApi } from '@/utils/api'
import { clearUrlToken, readUrlToken } from '@/utils/one-time-url-token'
import { getErrorReason } from '@/utils/response-normalizer'
import { useUserStore } from '@/stores/user'
import { useEventBus } from '@/utils/event-bus'
import { resolveSignedInTarget } from '@/utils/navigation-target'
import { takePostSignInTarget } from '@/utils/post-sign-in-target'
import UiButton from '@/components/ui/UiButton.vue'
import UiReadingPage from '@/components/ui/UiReadingPage.vue'

defineOptions({
    name: 'OAuthLinkConfirmView',
})

// feat-097: the link mailed when an OAuth sign-in matched an existing account. It links the
// provider and signs in, but only in the browser session that started that sign-in.

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const userStore = useUserStore()
const eventBus = useEventBus()

const status = ref<'loading' | 'success' | 'error'>('loading')
const message = ref('')

// feat-205: the token of the mailed link is taken out of the address before this page is
// shown and kept for it; the query is only what a caller that bypassed the router left.
const token = computed(() => {
    const kept = readUrlToken(route.path)
    if (kept !== '') return kept
    const rawToken = route.query.token
    return typeof rawToken === 'string' ? rawToken.trim() : ''
})

const ERROR_MESSAGES: Record<string, () => string> = {
    oauth_link_wrong_session: () => t('oauthLink.wrongSession'),
    used_token: () => t('oauthLink.used'),
    expired_token: () => t('oauthLink.expired'),
    invalid_token: () => t('oauthLink.invalid'),
    email_changed: () => t('oauthLink.emailChanged'),
    oauth_already_linked: () => t('oauthLink.alreadyLinked'),
}

function openSignedInTarget(): void {
    // The session now belongs to the linked account: the app reads it again (user, CSRF
    // token, WebSocket) and the next page waits for that before its auth check.
    userStore.resetReady()
    eventBus.emit('init_app')
    // feat-296 (Р13): confirming finishes the OAuth sign-in, so it ends like one: the page kept
    // for it, or the dashboard. A recovery session is sent on to its account page by the guard.
    void router.replace(
        resolveSignedInTarget({
            redirectQuery: undefined,
            storedOAuthTarget: takePostSignInTarget(),
            recovery: false,
            kind: 'link',
        }),
    )
}

async function confirmLink(): Promise<void> {
    if (token.value === '') {
        status.value = 'error'
        message.value = t('oauthLink.invalid')
        return
    }

    const { data, error } = await authApi.confirmOAuthLink({ token: token.value })
    if (error) {
        const reason = getErrorReason(data)
        const known = reason === undefined ? undefined : ERROR_MESSAGES[reason]
        status.value = 'error'
        message.value =
            known?.() ??
            (error.transportCode === 0 || error.transportCode >= 500
                ? t('oauthLink.failed')
                : error.message || t('oauthLink.failed'))
        return
    }

    if (data?.status !== 'success') {
        status.value = 'error'
        message.value = t('oauthLink.failed')
        return
    }

    // The link is spent: nothing of it stays in the browser.
    clearUrlToken(route.path)
    status.value = 'success'
    message.value = t('oauthLink.success')
    openSignedInTarget()
}

function goToLogin(): void {
    void router.push({ name: 'Login' })
}

onMounted(() => {
    void confirmLink()
})
</script>

<template>
    <UiReadingPage v-if="status === 'loading'">
        <p class="oauth-link-state" role="status">{{ t('oauthLink.loading') }}</p>
    </UiReadingPage>

    <UiReadingPage v-else-if="status === 'success'" :title="t('oauthLink.successTitle')">
        <p role="status">{{ message }}</p>
        <template #actions>
            <UiButton variant="primary" class="oauth-link-primary" @click="openSignedInTarget">
                {{ t('oauthLink.continue') }}
            </UiButton>
        </template>
    </UiReadingPage>

    <UiReadingPage v-else :title="t('oauthLink.errorTitle')">
        <p role="alert">{{ message }}</p>
        <template #actions>
            <UiButton variant="primary" class="oauth-link-primary" @click="goToLogin">
                {{ t('oauthLink.goToLogin') }}
            </UiButton>
        </template>
    </UiReadingPage>
</template>

<style scoped>
/* feat-301 (story 63): a service page in the reading column (UiReadingPage). */
.oauth-link-state {
    color: var(--text-secondary);
}
</style>

<script setup lang="ts">
import { ref, onMounted, defineComponent, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AuthModals from '../components/AuthModals.vue'
import { useStateStore } from '@/stores/state'
import { useUserStore } from '@/stores/user'
import { useRouter, useRoute } from 'vue-router'
import { useEventBus } from '@/utils/event-bus'
import { PRODUCT } from 'shared/product'
import { useAuthMethods } from '@/composables/useAuthMethods'

defineComponent({
    name: 'LoginView',
})

const { t } = useI18n({ useScope: 'global' })
const stateStore = useStateStore()
const userStore = useUserStore()
const router = useRouter()
const route = useRoute()
const eventBus = useEventBus()
// feat-351 (Р1): ask for the phone capabilities first, before the route watcher below opens a
// modal (a direct /register opens one at once).
useAuthMethods()

const isLoginModalVisible = ref(false)
const oauthError = ref('')
const oauthNotice = ref('')

const OAUTH_ERROR_REASONS = {
    oauth_link_revoked: 'login.socialLoginLinkRevoked',
    email_changed: 'login.socialLoginEmailChanged',
    oauth_already_linked: 'login.socialLoginAlreadyLinked',
    too_many_attempts: 'login.socialLoginTooManyAttempts',
} as const
const isRegisterModalVisible = ref(false)
const logoText = ref(PRODUCT.logoText)
const typingComplete = ref(false)
// const showAuthModals = ref(false)
const showLoginModal = () => {
    isLoginModalVisible.value = true
    isRegisterModalVisible.value = false
    if (route.name !== 'Login') {
        void router.replace({ name: 'Login' })
    }
}

const showRegisterModal = () => {
    isLoginModalVisible.value = false
    isRegisterModalVisible.value = true
    if (route.name !== 'Register') {
        void router.replace({ name: 'Register' })
    }
}

const closeAuthModals = () => {
    isLoginModalVisible.value = false
    isRegisterModalVisible.value = false
    if (route.name === 'Login' || route.name === 'Register') {
        void router.replace({ name: 'Home' })
    }
}

// Автоматический показ модального окна в PWA режиме или по маршруту
const checkAndShowModal = () => {
    const authModal = route.meta.authModal as string | undefined
    if (authModal === 'login') {
        isLoginModalVisible.value = true
        isRegisterModalVisible.value = false
    } else if (authModal === 'register') {
        isLoginModalVisible.value = false
        isRegisterModalVisible.value = true
    } else if (stateStore.isPWAMode) {
        isLoginModalVisible.value = true
    }
}

// Отслеживаем изменения PWA режима
watch(
    () => stateStore.isPWAMode,
    () => {
        checkAndShowModal()
    },
    { immediate: true },
)

// Отслеживаем изменения маршрута
watch(
    () => route.meta.authModal,
    () => {
        checkAndShowModal()
    },
)

// Эффект печатающего текста для лого
onMounted(() => {
    // Handle OAuth success redirect
    const queryOauth = route.query.oauth
    const queryError = route.query.error

    if (queryOauth === 'success') {
        // feat-296 (Р13): where an OAuth return ends is decided by the app alone
        // (initializeApp: `?redirect=`, the kept target, the dashboard). It read the session
        // before this page was shown and is already on its way there; a navigation here would
        // cancel it and lose the kept target.
        if (userStore.hasUser()) return
        // Not signed in yet: clear the query and have the app read the session.
        void router.replace({ query: {} })
        eventBus.emit('init_app')
        return
    }

    if (queryOauth === 'link_pending') {
        // feat-097: the provider's email belongs to an existing account. Nobody is signed in
        // yet: the link mailed to that address finishes the sign-in, in this browser only.
        oauthNotice.value = t('login.socialLoginLinkPending')
        void router.replace({ query: {} })
    }

    if (queryError === 'oauth_failed') {
        // The backend adds a reason for the refusals the user can act on (feat-097).
        const reason = route.query.reason
        oauthError.value =
            typeof reason === 'string' && reason in OAUTH_ERROR_REASONS
                ? t(OAUTH_ERROR_REASONS[reason as keyof typeof OAUTH_ERROR_REASONS])
                : t('login.socialLoginFailed')
        void router.replace({ query: {} })
    }

    // Проверяем PWA и маршрут сразу, не дожидаясь анимации
    checkAndShowModal()

    // feat-306: with less motion asked for, the logo is written at once.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        typingComplete.value = true
        return
    }

    const text = PRODUCT.logoText
    let i = 0
    logoText.value = ' '

    const typeWriter = () => {
        if (i < text.length) {
            logoText.value += text.charAt(i)
            i++
            setTimeout(typeWriter, 150)
        } else {
            typingComplete.value = true
        }
    }

    // Запускаем анимацию печати с небольшой задержкой
    setTimeout(typeWriter, 1000)
})
</script>

<template>
    <div class="login-page" data-testid="login-page">
        <!-- Desktop version -->
        <div
            v-if="!stateStore.isMobile"
            class="auth-container auth-container-desktop"
            data-testid="login-card"
        >
            <div class="logo" :class="{ 'typing-complete': typingComplete }">
                {{ logoText }}<span class="cursor"></span>
            </div>

            <div class="welcome-message">
                <h1>{{ PRODUCT.name }}</h1>
                <p>{{ t('login.heroSubtitle') }}</p>
            </div>

            <div class="features">
                <div class="feature-item">
                    <div class="feature-icon">
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 24 24"
                            width="24"
                            height="24"
                        >
                            <path
                                d="M12.87 15.07l-2.54-2.51.03-.03A17.52 17.52 0 0 0 14.07 6H17V4h-7V2H8v2H1v2h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z"
                                fill="currentColor"
                            />
                        </svg>
                    </div>
                    <div class="feature-text">
                        <h3>{{ t('login.featureSupportTitle') }}</h3>
                        <p>{{ t('login.featureSupportDesc') }}</p>
                    </div>
                </div>

                <div class="feature-item">
                    <div class="feature-icon">
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 24 24"
                            width="24"
                            height="24"
                        >
                            <path
                                d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-7 9h-2V5h2v6zm0 4h-2v-2h2v2z"
                                fill="currentColor"
                            />
                        </svg>
                    </div>
                    <div class="feature-text">
                        <h3>{{ t('login.featureAccountTitle') }}</h3>
                        <p>{{ t('login.featureAccountDesc') }}</p>
                    </div>
                </div>

                <div class="feature-item">
                    <div class="feature-icon">
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 24 24"
                            width="24"
                            height="24"
                        >
                            <path
                                d="M12 1a9 9 0 0 1 9 9c0 4.17-2.84 7.67-6.7 8.67L12 21l-2.3-2.33C5.84 17.67 3 14.17 3 10a9 9 0 0 1 9-9zm0 2a7 7 0 0 0-7 7c0 3.31 2.24 6.1 5.37 6.93L12 18.53l1.63-1.6C16.76 16.1 19 13.31 19 10a7 7 0 0 0-7-7zm1 3v4h3l-4 5v-4H9l4-5z"
                                fill="currentColor"
                            />
                        </svg>
                    </div>
                    <div class="feature-text">
                        <h3>{{ t('login.featureVoiceTitle') }}</h3>
                        <p>{{ t('login.featureVoiceDesc') }}</p>
                    </div>
                </div>
            </div>

            <div v-if="oauthError" class="oauth-error" role="alert">{{ oauthError }}</div>
            <div v-if="oauthNotice" class="oauth-notice" role="status">{{ oauthNotice }}</div>

            <div class="auth-buttons">
                <button class="auth-button" @click="showLoginModal">{{ t('login.signIn') }}</button>
                <button class="auth-button register" @click="showRegisterModal">
                    {{ t('login.createAccount') }}
                </button>
            </div>

            <div class="manifesto-link-container">
                <router-link to="/about" class="manifesto-link">{{ t('login.about') }}</router-link>
            </div>
        </div>

        <!-- Mobile version - minimalistic -->
        <div v-else class="auth-container auth-container-mobile" data-testid="login-card">
            <div class="welcome-message">
                <h1>{{ t('login.mobileTitle', { name: PRODUCT.name }) }}</h1>
                <p>{{ t('login.mobileSubtitle') }}</p>
            </div>
            <div v-if="oauthError" class="oauth-error" role="alert">{{ oauthError }}</div>
            <div v-if="oauthNotice" class="oauth-notice" role="status">{{ oauthNotice }}</div>
            <div class="auth-buttons">
                <button class="auth-button" @click="showLoginModal">{{ t('login.signIn') }}</button>
                <button class="auth-button register" @click="showRegisterModal">
                    {{ t('login.createAccount') }}
                </button>
            </div>

            <div class="manifesto-link-container">
                <router-link to="/about" class="manifesto-link">{{ t('login.about') }}</router-link>
            </div>
        </div>

        <AuthModals
            :show-login="isLoginModalVisible"
            :show-register="isRegisterModalVisible"
            @close="closeAuthModals"
            @show-login="showLoginModal"
            @show-register="showRegisterModal"
            v-if="isLoginModalVisible || isRegisterModalVisible"
        />
    </div>
</template>

<style scoped>
/* feat-299 (stories 18–20): `/` and `/login` look like the landing. The page is --surface-0 (the
   landing's --color-bg), the card --surface-1 with a thin border; the main button is filled in the
   accent with --on-accent text, the second one is neutral (surface, border, --text-primary) and
   shows the accent in its border on hover, as the landing's `.button--secondary`. Sizes are rem,
   so they follow the user's font size; only tokens, so every palette and mode works. */
.login-page {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    /* feat-350: the window scrolls, so the card is centred in the window under the header (none on
       `/` and `/login`: --app-header-offset is 0 there). */
    min-height: calc(100dvh - var(--app-header-offset, 0px));
    width: 100%;
    background-color: var(--surface-0);
    padding: var(--space-5) var(--space-4);
    padding-bottom: max(var(--space-5), env(safe-area-inset-bottom, 0px));
}

.auth-container {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    background-color: var(--surface-1);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-sm);
}

.auth-container-desktop {
    max-width: 37.5rem;
    padding: var(--space-8) var(--space-8) var(--space-6);
}

.auth-container-mobile {
    max-width: 100%;
    padding: var(--space-6) var(--space-5);
}

.logo {
    font-size: 2.625rem;
    font-weight: 800;
    color: var(--accent-text);
    margin-bottom: var(--space-6);
    letter-spacing: -0.02em;
    position: relative;
    display: inline-block;
}

.cursor {
    position: absolute;
    right: -12px;
    top: 5%;
    height: 90%;
    width: 3px;
    background-color: var(--accent-text);
    animation: blink 1s infinite;
}

.typing-complete .cursor {
    animation: fadeOut 0.5s forwards;
}

@keyframes blink {
    0%,
    100% {
        opacity: 0;
    }
    50% {
        opacity: 1;
    }
}

@media (prefers-reduced-motion: reduce) {
    .cursor,
    .typing-complete .cursor {
        animation: none;
        opacity: 0;
    }
}

@keyframes fadeOut {
    from {
        opacity: 1;
    }
    to {
        opacity: 0;
        visibility: hidden;
    }
}

.welcome-message {
    text-align: center;
    margin-bottom: var(--space-6);
    width: 100%;
}

.welcome-message h1 {
    font-size: 2rem;
    font-weight: 700;
    line-height: var(--line-height-tight);
    margin-bottom: var(--space-2);
    color: var(--text-primary);
}

.welcome-message p {
    font-size: var(--font-size-md);
    line-height: var(--line-height-base);
    color: var(--text-secondary);
    margin: 0;
}

.features {
    display: grid;
    gap: var(--space-3);
    width: 100%;
    margin-bottom: var(--space-6);
}

.feature-item {
    display: flex;
    align-items: flex-start;
    gap: var(--space-4);
    padding: var(--space-4);
    background-color: var(--surface-0);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
}

.feature-icon {
    width: 2.5rem;
    height: 2.5rem;
    background-color: var(--accent-light);
    color: var(--accent-text);
    border-radius: var(--radius-control);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
}

.feature-text h3 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-snug);
    margin: 0 0 var(--space-1);
    color: var(--text-primary);
}

.feature-text p {
    font-size: var(--font-size-base);
    color: var(--text-secondary);
    margin: 0;
    line-height: var(--line-height-base);
}

.auth-buttons {
    display: flex;
    gap: var(--space-3);
    width: 100%;
    max-width: 25rem;
}

.auth-container-desktop .auth-buttons {
    margin-top: var(--space-2);
}

.auth-container-mobile .auth-buttons {
    flex-direction: column;
}

.auth-button {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 3rem;
    padding: var(--space-3) var(--space-6);
    border: 1px solid var(--accent-color);
    border-radius: var(--radius-control);
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
    background-color: var(--accent-color);
    color: var(--on-accent);
    transition:
        background-color var(--duration-fast) var(--ease-standard),
        border-color var(--duration-fast) var(--ease-standard);
}

.auth-button:hover {
    background-color: var(--accent-hover);
    border-color: var(--accent-hover);
}

.auth-button:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

.auth-button.register {
    background-color: var(--surface-1);
    border-color: var(--border-color);
    color: var(--text-primary);
}

.auth-button.register:hover {
    background-color: var(--surface-1);
    border-color: var(--accent-color);
}

.manifesto-link-container {
    text-align: center;
    margin-top: var(--space-5);
}

.manifesto-link {
    color: var(--accent-text);
    text-decoration: none;
    font-weight: var(--font-weight-medium);
}

.manifesto-link:hover {
    text-decoration: underline;
}

.manifesto-link:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
    border-radius: 4px;
}

.oauth-error,
.oauth-notice {
    width: 100%;
    max-width: 25rem;
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-control);
    font-size: var(--font-size-base);
    font-weight: var(--font-weight-medium);
    text-align: center;
    margin-bottom: var(--space-4);
}

.oauth-error {
    background-color: var(--danger-bg);
    color: var(--danger-text);
}

.oauth-notice {
    background-color: var(--accent-light);
    color: var(--text-primary);
}
</style>

<script setup lang="ts">
// feat-292: how to install the app in Safari, which has no install prompt of its own. Opened only
// from the "Install App" item of the menu, never by itself. The steps follow Safari's own menus,
// named as the localised Safari shows them.
//
// Teleported to <body>: the menu lives inside the header, whose `backdrop-filter` (dark theme)
// makes it the containing block of `position: fixed`, and whose z-index caps any stacking inside
// it below --z-modal. UiModal itself is not teleported.
import { computed, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { PRODUCT } from 'shared/product'
import UiButton from '@/components/ui/UiButton.vue'
import UiModal from '@/components/ui/UiModal.vue'
import type { AppleInstallPlatform } from '@/utils/apple-install'
import { appInstallUrl } from '@/utils/apple-install'

const props = defineProps<{ platform: AppleInstallPlatform }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const descriptionId = useId()

type StepIcon = 'share' | 'add' | 'dock' | 'toggle' | null
interface Step {
    icon: StepIcon
    text: string
}

const steps = computed<Step[]>(() => {
    switch (props.platform) {
        case 'ios-safari':
            return [
                { icon: 'share', text: t('pwaInstall.ios.share') },
                { icon: 'add', text: t('pwaInstall.ios.addToHome') },
                { icon: 'toggle', text: t('pwaInstall.ios.webApp') },
                { icon: null, text: t('pwaInstall.ios.add') },
            ]
        case 'macos-safari':
            return [
                { icon: 'share', text: t('pwaInstall.macos.menu') },
                { icon: 'dock', text: t('pwaInstall.macos.addToDock') },
                { icon: null, text: t('pwaInstall.macos.add') },
            ]
        case 'ios-other':
            return [
                { icon: 'share', text: t('pwaInstall.iosOther.share') },
                { icon: 'add', text: t('pwaInstall.iosOther.addToHome') },
            ]
        default:
            return []
    }
})

// The start address of the manifest, not the page the user is on.
const installUrl = appInstallUrl(window.location.origin)
const copyState = ref<'idle' | 'copied' | 'failed'>('idle')

async function copyLink(): Promise<void> {
    try {
        await navigator.clipboard.writeText(installUrl)
        copyState.value = 'copied'
    } catch {
        copyState.value = 'failed'
    }
}
</script>

<template>
    <Teleport to="body">
        <UiModal
            :title="t('pwaInstall.title', { name: PRODUCT.name })"
            size="sm"
            :described-by="descriptionId"
            testid="apple-install-dialog"
            @close="emit('close')"
        >
            <div class="apple-install-app">
                <img src="/icons/icon_192x192.png" alt="" width="48" height="48" />
                <p :id="descriptionId">{{ PRODUCT.description }}</p>
            </div>

            <!-- role="list": WebKit drops the list role of a list with list-style: none. -->
            <ol class="apple-install-steps" role="list" :data-platform="platform">
                <li v-for="(step, index) in steps" :key="index">
                    <svg
                        v-if="step.icon === 'share'"
                        class="step-icon"
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.8"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                    >
                        <path d="M12 3v12M8 7l4-4 4 4" />
                        <path
                            d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2"
                        />
                    </svg>
                    <svg
                        v-else-if="step.icon === 'add'"
                        class="step-icon"
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.8"
                        stroke-linecap="round"
                    >
                        <rect x="4" y="4" width="16" height="16" rx="3" />
                        <path d="M12 8v8M8 12h8" />
                    </svg>
                    <svg
                        v-else-if="step.icon === 'dock'"
                        class="step-icon"
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.8"
                        stroke-linecap="round"
                    >
                        <rect x="3" y="4" width="18" height="14" rx="2" />
                        <path d="M7 15h2M11 15h2M15 15h2M2 21h20" />
                    </svg>
                    <svg
                        v-else-if="step.icon === 'toggle'"
                        class="step-icon"
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.8"
                    >
                        <rect x="2" y="7" width="20" height="10" rx="5" />
                        <circle cx="17" cy="12" r="3" fill="currentColor" />
                    </svg>
                    <span v-else class="step-icon" aria-hidden="true"></span>
                    <span>{{ step.text }}</span>
                </li>
            </ol>

            <p v-if="platform === 'macos-safari'" class="apple-install-note">
                {{ t('pwaInstall.macos.sonoma') }}
            </p>

            <div v-if="platform === 'ios-other'" class="apple-install-fallback">
                <p>{{ t('pwaInstall.iosOther.fallback') }}</p>
                <UiButton data-testid="apple-install-copy" @click="copyLink">
                    {{ t('pwaInstall.iosOther.copy') }}
                </UiButton>
                <p role="status" class="apple-install-status">
                    <template v-if="copyState === 'copied'">
                        {{ t('pwaInstall.iosOther.copied') }}
                    </template>
                    <template v-else-if="copyState === 'failed'">
                        {{ t('pwaInstall.iosOther.copyFailed') }}
                    </template>
                </p>
                <code v-if="copyState === 'failed'" data-testid="apple-install-url">{{
                    installUrl
                }}</code>
            </div>

            <template #footer>
                <UiButton
                    variant="primary"
                    data-testid="apple-install-close"
                    @click="emit('close')"
                >
                    {{ t('pwaInstall.close') }}
                </UiButton>
            </template>
        </UiModal>
    </Teleport>
</template>

<style scoped>
.apple-install-app {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 12px;
    color: var(--text-secondary);
}

.apple-install-app img {
    flex: none;
    border-radius: var(--radius-sm);
}

.apple-install-app p {
    margin: 0;
}

.apple-install-steps {
    margin: 0 0 12px;
    padding: 0;
    list-style: none;
    counter-reset: step;
}

.apple-install-steps li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 0;
    border-top: 1px solid var(--border-color);
    counter-increment: step;
}

.apple-install-steps li::before {
    content: counter(step) '.';
    flex: none;
    min-width: 1.5em;
    color: var(--text-secondary);
}

.step-icon {
    flex: none;
    width: 20px;
    height: 20px;
    color: var(--accent-color);
}

.apple-install-note,
.apple-install-fallback p {
    margin: 0 0 12px;
    color: var(--text-secondary);
}

.apple-install-fallback {
    margin-bottom: 12px;
}

.apple-install-fallback .apple-install-status {
    margin: 8px 0 0;
}

/* Kept in the page while empty (a live region), without taking room. */
.apple-install-fallback .apple-install-status:empty {
    margin: 0;
}

.apple-install-fallback code {
    display: block;
    margin: 8px 0 0;
    word-break: break-all;
    user-select: all;
}
</style>

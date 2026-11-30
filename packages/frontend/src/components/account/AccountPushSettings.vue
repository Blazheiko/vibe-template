<script setup lang="ts">
// feat-286: Web Push on this device: subscribe, unsubscribe, send a test.
import { onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AccountSection from './AccountSection.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { usePushStore } from '@/stores/push'
import { pushSubscriptionApi } from '@/utils/api'
import { getResponseMessage } from '@/utils/response-normalizer'

const { t } = useI18n()
const pushStore = usePushStore()

const pushNotificationsEnabled = ref(pushStore.isSubscribedToPush)
const isPushToggling = ref(false)
const pushStatusMessage = ref('')
const isTestingPush = ref(false)
const testPushResult = ref('')

function showPushStatus(message: string): void {
    pushStatusMessage.value = message
    window.setTimeout(() => {
        pushStatusMessage.value = ''
    }, 5000)
}

async function togglePushNotifications(): Promise<void> {
    const wantEnabled = pushNotificationsEnabled.value
    isPushToggling.value = true
    pushStatusMessage.value = ''
    try {
        if (wantEnabled) {
            const hasPermission = await pushStore.ensureNotificationPermission()
            if (!hasPermission) {
                pushNotificationsEnabled.value = false
                showPushStatus(t('account.settings.errorPermissionDenied'))
                return
            }

            const subscription = await pushStore.subscribeToPush()
            pushNotificationsEnabled.value = subscription !== null
            showPushStatus(
                subscription !== null
                    ? t('account.settings.successPushEnabled')
                    : t('account.settings.errorSubscribeFailed'),
            )
        } else {
            const result = await pushStore.unsubscribeFromPush()
            pushNotificationsEnabled.value = !result
            showPushStatus(
                result
                    ? t('account.settings.successPushDisabled')
                    : t('account.settings.errorUnsubscribeFailed'),
            )
        }
    } finally {
        isPushToggling.value = false
    }
}

async function sendTestPush(): Promise<void> {
    isTestingPush.value = true
    testPushResult.value = ''
    try {
        const response = await pushSubscriptionApi.testPush()
        testPushResult.value = getResponseMessage(
            response.data ?? response.error,
            response.error?.message ?? 'Failed to send test push',
        )
    } finally {
        isTestingPush.value = false
    }
}

// The account page renders this section only outside a recovery session (feat-245, Р8).
onMounted(() => {
    void pushStore.ensurePushSubscriptionsLoaded()
})

watch(
    () => pushStore.isSubscribedToPush,
    (newValue) => {
        pushNotificationsEnabled.value = newValue
    },
)
</script>

<template>
    <AccountSection
        id="push"
        :title="t('account.settings.pushNotifications')"
        :description="t('account.sections.push')"
    >
        <label class="setting-row">
            <span>{{ t('account.settings.enablePushNotifications') }}</span>
            <input
                v-model="pushNotificationsEnabled"
                type="checkbox"
                :disabled="isPushToggling"
                @change="togglePushNotifications"
            />
        </label>
        <UiButton variant="secondary" :disabled="isTestingPush" @click="sendTestPush">
            {{ t('account.settings.testPush') }}
        </UiButton>
        <p v-if="pushStatusMessage" class="form-message">{{ pushStatusMessage }}</p>
        <p v-if="testPushResult" class="form-message">{{ testPushResult }}</p>
    </AccountSection>
</template>

<style scoped src="./account-sections.css"></style>

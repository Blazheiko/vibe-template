<script setup lang="ts">
// The account page. feat-286: a container of its sections (components/account/Account*.vue);
// each section owns its state, its requests and its messages.
import { computed, nextTick, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { useUserStore } from '@/stores/user'
import { isStaffMfaReason } from '@/utils/staff-mfa'
import AccountAvatarSection from '@/components/account/AccountAvatarSection.vue'
import AccountProfileForm from '@/components/account/AccountProfileForm.vue'
import AccountPasswordSection from '@/components/account/AccountPasswordSection.vue'
import AccountSignInMethods from '@/components/account/AccountSignInMethods.vue'
import AccountContactLinking from '@/components/account/AccountContactLinking.vue'
import AccountAppearanceSettings from '@/components/account/AccountAppearanceSettings.vue'
import AccountPushSettings from '@/components/account/AccountPushSettings.vue'
import ActiveSessions from '@/components/account/ActiveSessions.vue'
import SignInSecurity from '@/components/account/SignInSecurity.vue'
import NotificationPreferences from '@/components/account/NotificationPreferences.vue'

defineOptions({
    name: 'UserAccount',
})

const userStore = useUserStore()
const route = useRoute()

// feat-247 (Р10): the admin area sends a staff session it refused for the staff MFA rule to
// `?section=security&reason=…`; the security section explains the reason and is scrolled to.
const staffMfaReason = computed(() => {
    const reason = route.query.reason
    return isStaffMfaReason(reason) ? reason : null
})
onMounted(() => {
    if (route.query.section !== 'security') return
    void nextTick(() => {
        document.querySelector('[data-testid="mfa-settings"]')?.scrollIntoView({ block: 'start' })
    })
})

// feat-245 (Р8): a recovery session may use only the recovery routes.
// A store without the field (an older test double) counts as no recovery.
// The store learns it from main/init, which may answer after this page mounted; the sections
// that load the push subscriptions and the sign-in methods mount only outside a recovery.
const inRecovery = computed(() => (userStore.recovery ?? null) !== null)
</script>

<template>
    <div v-if="inRecovery" class="account-page">
        <SignInSecurity />
    </div>
    <div v-else class="account-page">
        <AccountAvatarSection />
        <AccountProfileForm />
        <AccountPasswordSection />
        <SignInSecurity :staff="userStore.isStaff()" :staff-reason="staffMfaReason" />
        <ActiveSessions />
        <AccountSignInMethods />
        <AccountContactLinking />
        <AccountAppearanceSettings />
        <AccountPushSettings />
        <NotificationPreferences />
    </div>
</template>

<style scoped src="../components/account/account-sections.css"></style>

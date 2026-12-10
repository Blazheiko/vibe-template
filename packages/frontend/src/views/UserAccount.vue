<script setup lang="ts">
// The account page. A container of its sections (components/account/Account*.vue);
// each section owns its state, its requests and its messages. The profile head, then
// the sections next to a section navigation (from 1024px; one column below).
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useUserStore } from '@/stores/user'
import { isStaffMfaReason } from '@/utils/staff-mfa'
import { scrollToHash } from '@/utils/scroll-to-hash'
import {
    ACCOUNT_SECTIONS,
    SETTINGS_MODULE_SECTIONS,
    SIGN_IN_MODULE_SECTIONS,
    type AccountSectionId,
} from '@/components/account/account-sections'
import AccountAvatarSection from '@/components/account/AccountAvatarSection.vue'
import AccountProfileForm from '@/components/account/AccountProfileForm.vue'
import AccountPasswordSection from '@/components/account/AccountPasswordSection.vue'
import AccountContactLinking from '@/components/account/AccountContactLinking.vue'
import AccountAppearanceSettings from '@/components/account/AccountAppearanceSettings.vue'
import ActiveSessions from '@/components/account/ActiveSessions.vue'
import SignInSecurity from '@/components/account/SignInSecurity.vue'
import NotificationPreferences from '@/components/account/NotificationPreferences.vue'

defineOptions({
    name: 'UserAccount',
})

const { t } = useI18n()
const userStore = useUserStore()
const route = useRoute()
const router = useRouter()

// The admin area sends a staff session it refused for the staff MFA rule to
// `/account?reason=…#security`; the security section explains the reason. The
// router scrolls to the fragment, like any section link.
const staffMfaReason = computed(() => {
    const reason = route.query.reason
    return isStaffMfaReason(reason) ? reason : null
})

// A section link goes through the router, which scrolls the window to the fragment
// (router/scroll-restore.ts, scroll-to-hash.ts) and keeps the address shareable
// (`/account#sessions`).
// The fragment already in the address: a push of it is a duplicated navigation that scrolls
// nothing, so the section is scrolled to here.
function goToSection(id: AccountSectionId): void {
    if (route.hash.slice(1) === id) void scrollToHash(route.hash.slice(1))
    else void router.push({ hash: `#${id}` })
}

// A recovery session may use only the recovery routes.
// A store without the field (an older test double) counts as no recovery.
// The store learns it from main/init, which may answer after this page mounted; the sections
// that load the push subscriptions and the sign-in methods mount only outside a recovery.
const inRecovery = computed(() => (userStore.recovery ?? null) !== null)
</script>

<template>
    <div v-if="inRecovery" class="account-page account-page--recovery">
        <SignInSecurity />
    </div>
    <div v-else class="account-page">
        <AccountAvatarSection />
        <div class="account-layout">
            <nav class="account-nav" :aria-label="t('account.nav.label')">
                <ul class="account-nav__list">
                    <li v-for="section in ACCOUNT_SECTIONS" :key="section.id">
                        <a
                            class="account-nav__link"
                            :href="`#${section.id}`"
                            :aria-current="route.hash === `#${section.id}` ? 'location' : undefined"
                            @click.prevent="goToSection(section.id)"
                        >
                            {{ t(section.title) }}
                        </a>
                    </li>
                </ul>
            </nav>
            <div class="account-sections">
                <AccountProfileForm />
                <AccountPasswordSection />
                <SignInSecurity :staff="userStore.isStaff()" :staff-reason="staffMfaReason" />
                <ActiveSessions />
                <component
                    :is="section.component"
                    v-for="section in SIGN_IN_MODULE_SECTIONS"
                    :key="section.id"
                />
                <AccountContactLinking />
                <AccountAppearanceSettings />
                <component
                    :is="section.component"
                    v-for="section in SETTINGS_MODULE_SECTIONS"
                    :key="section.id"
                />
                <NotificationPreferences />
            </div>
        </div>
    </div>
</template>

<style scoped>
.account-page {
    width: min(1120px, calc(100% - 2 * var(--space-4)));
    margin: var(--space-6) auto var(--space-12);
}

.account-page--recovery {
    max-width: 720px;
}

.account-layout {
    display: grid;
    gap: var(--space-8);
}

.account-sections {
    display: grid;
    gap: var(--space-8);
    min-width: 0;
}

/* Below 1024px the page is one column and the sections follow one another: no navigation. */
.account-nav {
    display: none;
}

@media (min-width: 1024px) {
    .account-layout {
        grid-template-columns: 12rem minmax(0, 1fr);
        align-items: start;
    }

    .account-nav {
        display: block;
        position: sticky;
        /* Pinned under the sticky header, where a section's anchor lands. */
        top: calc(var(--app-header-offset) + var(--space-4));
    }
}

.account-nav__list {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.account-nav__link {
    display: block;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    line-height: var(--line-height-snug);
    text-decoration: none;
    transition:
        background-color var(--duration-fast) var(--ease-standard),
        color var(--duration-fast) var(--ease-standard);
}

.account-nav__link:hover {
    background-color: var(--surface-2);
    color: var(--text-primary);
}

.account-nav__link[aria-current='location'] {
    background-color: var(--accent-light);
    color: var(--accent-text);
}

.account-nav__link:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}
</style>

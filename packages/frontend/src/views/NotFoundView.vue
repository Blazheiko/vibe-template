<script setup lang="ts">
// feat-284: the page of an address no route has (the catch-all route). The server answers the
// SPA shell with 200 for any path; a real 404 status is a change of the server fallback.
// feat-301: a service page in the reading column.
// The home link: the signed-in home for a session, the start page otherwise.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import UiReadingPage from '@/components/ui/UiReadingPage.vue'
import { useUserStore } from '@/stores/user'
import { SIGNED_IN_HOME } from '@/utils/navigation-target'
const { t } = useI18n()
const userStore = useUserStore()
const home = computed(() => (userStore.hasUser() ? SIGNED_IN_HOME : '/'))
</script>

<template>
    <UiReadingPage class="not-found" :title="t('notFound.title')">
        <p>{{ t('notFound.text') }}</p>
        <template #actions>
            <router-link :to="home" class="home-link">{{ t('notFound.home') }}</router-link>
        </template>
    </UiReadingPage>
</template>

<style scoped>
.home-link {
    color: var(--accent-text);
    font-weight: var(--font-weight-medium);
}
</style>

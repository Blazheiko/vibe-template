<script setup lang="ts">
// feat-284: the page of an address no route has (the catch-all route). The server answers the
// SPA shell with 200 for any path; a real 404 status is a change of the server fallback.
// feat-301: a service page in the reading column.
import { useI18n } from 'vue-i18n'
import UiReadingPage from '@/components/ui/UiReadingPage.vue'
const { t } = useI18n()
</script>

<template>
    <UiReadingPage class="not-found" :title="t('notFound.title')">
        <p>{{ t('notFound.text') }}</p>
        <template #actions>
            <router-link to="/" class="home-link">{{ t('notFound.home') }}</router-link>
        </template>
    </UiReadingPage>
</template>

<style scoped>
.home-link {
    color: var(--accent-text);
    font-weight: var(--font-weight-medium);
}
</style>

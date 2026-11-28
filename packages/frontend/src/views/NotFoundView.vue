<script setup lang="ts">
// feat-284: the page of an address no route has (the catch-all route). The server answers the
// SPA shell with 200 for any path; a real 404 status is a change of the server fallback.
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
</script>

<template>
    <main class="static-view not-found">
        <section class="static-section">
            <h1>{{ t('notFound.title') }}</h1>
            <p>{{ t('notFound.text') }}</p>
            <router-link to="/" class="home-link">{{ t('notFound.home') }}</router-link>
        </section>
    </main>
</template>

<style scoped>
.not-found {
    text-align: center;
}

.home-link {
    color: var(--accent-color);
    font-weight: 500;
}
</style>

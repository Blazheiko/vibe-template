<script setup lang="ts">
import { PRODUCT } from 'shared/product'
import UiReadingPage from '@/components/ui/UiReadingPage.vue'
</script>

<template>
    <UiReadingPage class="static-view" title="About">
        <p>{{ PRODUCT.description }}</p>
    </UiReadingPage>
</template>

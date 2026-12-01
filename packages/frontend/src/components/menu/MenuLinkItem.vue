<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import MenuItemIcon from './MenuItemIcon.vue'
import type { MenuLink } from './menu-items'

// feat-312: a menu item that opens a page. The menu handles the click (it closes itself first);
// the `.menu-item` styles are the menu's, which reach this root element through its scope.
defineProps<{ link: MenuLink }>()

const { t } = useI18n()
</script>

<template>
    <button type="button" class="menu-item">
        <MenuItemIcon :d="link.icon" />
        {{ t(link.labelKey) }}
    </button>
</template>

<script setup lang="ts">
// feat-286: the look of the app: theme, font size and colour theme (feat-232).
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import UiButton from '@/components/ui/UiButton.vue'
import { useStateStore } from '@/stores/state'
import { useProfileSave } from '@/composables/useProfileSave'
import { usePreferences } from '@/composables/usePreferences'
import { COLOR_THEMES, FONT_SIZE_MAX, FONT_SIZE_MIN, type ColorTheme } from 'shared/enums'

const { t } = useI18n()
const stateStore = useStateStore()
const profileSave = useProfileSave()
const preferences = usePreferences()

// The swatch of each color theme; the list itself is shared/enums COLOR_THEMES (feat-232).
const COLOR_THEME_LOOK: Record<ColorTheme, { label: string; accent: string }> = {
    ocean: { label: 'Ocean', accent: '#4E7FA8' },
    mint: { label: 'Mint', accent: '#3D8A62' },
    lavender: { label: 'Lavender', accent: '#7059A6' },
    rose: { label: 'Rose', accent: '#A8627A' },
    sunset: { label: 'Sunset', accent: '#B8693C' },
    monochrome: { label: 'Mono', accent: '#5E6B78' },
}
const colorThemes = COLOR_THEMES.map((value) => ({ value, ...COLOR_THEME_LOOK[value] }))

// The shown preferences: the confirmed profile with the unsaved changes on top (Р11).
const shownPreferences = computed(() => profileSave.shown.value?.preferences ?? null)
const themeChoice = computed(() => shownPreferences.value?.theme ?? null)
const colorThemeChoice = computed(() => shownPreferences.value?.colorTheme ?? null)
const fontSizeChoice = computed(() => shownPreferences.value?.fontSize ?? null)
const fontSize = computed(() => stateStore.fontSize)

function onFontSizeInput(event: Event): void {
    void preferences.setFontSize(Number((event.target as HTMLInputElement).value))
}

const settingsMessage = computed(() => {
    const failure = profileSave.lastFailure.value
    if (failure === null) return ''
    if (failure.kind === 'rate_limited') return t('account.profile.errorRateLimited')
    return t('account.settings.errorSave')
})
</script>

<template>
    <section class="panel" data-testid="preferences">
        <h2>{{ t('account.settings.title') }}</h2>
        <fieldset class="setting-group">
            <legend>{{ t('account.settings.theme') }}</legend>
            <label class="setting-choice">
                <input
                    type="radio"
                    name="theme"
                    value="system"
                    :checked="themeChoice === null"
                    @change="preferences.setTheme(null)"
                />
                {{ t('account.settings.themeSystem') }}
            </label>
            <label class="setting-choice">
                <input
                    type="radio"
                    name="theme"
                    value="light"
                    :checked="themeChoice === 'light'"
                    @change="preferences.setTheme('light')"
                />
                {{ t('account.settings.themeLight') }}
            </label>
            <label class="setting-choice">
                <input
                    type="radio"
                    name="theme"
                    value="dark"
                    :checked="themeChoice === 'dark'"
                    @change="preferences.setTheme('dark')"
                />
                {{ t('account.settings.themeDark') }}
            </label>
        </fieldset>
        <div class="setting-row">
            <label for="font-size-range">{{ t('account.settings.fontSize') }}</label>
            <input
                id="font-size-range"
                :value="fontSize"
                type="range"
                name="font-size"
                :min="FONT_SIZE_MIN"
                :max="FONT_SIZE_MAX"
                step="1"
                @input="onFontSizeInput"
            />
            <UiButton
                variant="secondary"
                data-testid="font-size-default"
                :disabled="fontSizeChoice === null"
                @click="preferences.setFontSize(null)"
            >
                {{ t('account.settings.default') }}
            </UiButton>
        </div>
        <div class="theme-grid">
            <button
                v-for="theme in colorThemes"
                :key="theme.value"
                type="button"
                class="theme-button"
                :data-color-theme="theme.value"
                :aria-pressed="colorThemeChoice === theme.value"
                :style="{ '--theme-color': theme.accent }"
                @click="preferences.setColorTheme(theme.value)"
            >
                {{ theme.label }}
            </button>
            <button
                type="button"
                class="theme-button"
                data-testid="color-theme-default"
                :aria-pressed="colorThemeChoice === null"
                @click="preferences.setColorTheme(null)"
            >
                {{ t('account.settings.default') }}
            </button>
        </div>
        <p v-if="settingsMessage" class="form-message" role="status">{{ settingsMessage }}</p>
    </section>
</template>

<style scoped src="./account-sections.css"></style>

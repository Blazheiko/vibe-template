<script setup lang="ts">
// feat-286: the look of the app: mode, font size and palette (feat-232, feat-294).
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import AccountSection from './AccountSection.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { useStateStore } from '@/stores/state'
import { useProfileSave } from '@/composables/useProfileSave'
import { usePreferences } from '@/composables/usePreferences'
import { COLOR_THEMES, FONT_SIZE_MAX, FONT_SIZE_MIN } from 'shared/enums'

const { t } = useI18n()
const stateStore = useStateStore()
const profileSave = useProfileSave()
const preferences = usePreferences()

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
    <AccountSection
        id="appearance"
        :title="t('account.settings.title')"
        :description="t('account.sections.appearance')"
        data-testid="preferences"
    >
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
            <label class="setting-label" for="font-size-range">{{
                t('account.settings.fontSize')
            }}</label>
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
        <fieldset class="setting-group">
            <legend>{{ t('account.settings.palette') }}</legend>
            <div class="theme-grid">
                <!-- feat-294 (Р3): the colour comes from the palette rules of styles.css through
                     data-theme on the swatch only, so the button keeps the surface of the page. -->
                <button
                    v-for="theme in COLOR_THEMES"
                    :key="theme"
                    type="button"
                    class="theme-button"
                    :data-color-theme="theme"
                    :aria-pressed="colorThemeChoice === theme"
                    @click="preferences.setColorTheme(theme)"
                >
                    <span class="theme-swatch" :data-theme="theme" aria-hidden="true"></span>
                    {{ t(`account.settings.paletteNames.${theme}`) }}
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
        </fieldset>
        <p v-if="settingsMessage" class="form-message" role="status">{{ settingsMessage }}</p>
    </AccountSection>
</template>

<style scoped src="./account-sections.css"></style>

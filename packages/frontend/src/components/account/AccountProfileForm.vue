<script setup lang="ts">
// The profile form of the account page (name, language, time zone).
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AccountSection from './AccountSection.vue'
import UiSelect from '@/components/ui/UiSelect.vue'
import UiInput from '@/components/ui/UiInput.vue'
import UiField from '@/components/ui/UiField.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { useUserStore } from '@/stores/user'
import { useProfileSave, type ProfileChanges } from '@/composables/useProfileSave'
import { SHIPPED_LOCALE_CODES, resolveLanguageNativeName } from 'shared/enums'
import { allowedTimeZones, UTC_TIME_ZONE } from 'shared/utils'
import type { Profile } from 'shared'

const { t } = useI18n()
const userStore = useUserStore()
const profileSave = useProfileSave()

// The profile form. Each field is tracked on its own:
// a field the user has not touched follows the profile (another tab may change it), and only the
// fields the user edited are sent. After an answer, a field goes back to following the profile
// only if it still holds what was sent; text typed while the request was under way stays.
type ProfileFormField = 'name' | 'locale' | 'timeZone'
const PROFILE_FORM_FIELDS: readonly ProfileFormField[] = ['name', 'locale', 'timeZone']
const profileForm = reactive<Record<ProfileFormField, string>>({
    name: '',
    locale: '',
    timeZone: '',
})
const editedFields = reactive(new Set<ProfileFormField>())
const timeZoneSearch = ref('')
const isSavingProfile = ref(false)
const profileMessage = ref('')
const nameError = ref('')

const localeOptions = SHIPPED_LOCALE_CODES.map((code) => ({
    value: code,
    label: resolveLanguageNativeName(code),
}))
const timeZones = allowedTimeZones()
const filteredTimeZones = computed(() => {
    const query = timeZoneSearch.value.trim().toLowerCase().replace(/ /g, '_')
    const matches =
        query === '' ? timeZones : timeZones.filter((zone) => zone.toLowerCase().includes(query))
    const selected = profileForm.timeZone
    // The chosen zone stays in the list, whatever the search shows.
    return selected !== '' && !matches.includes(selected) ? [selected, ...matches] : matches
})

/** The value of a form field in a profile: '' is "same as the browser" for the selects. */
function profileValue(profile: Profile, field: ProfileFormField): string {
    if (field === 'name') return profile.name
    return profile.preferences[field] ?? ''
}

/** The untouched fields show the profile as it is now. */
function syncUntouchedFields(): void {
    const profile = userStore.profile
    if (profile === null) return
    for (const field of PROFILE_FORM_FIELDS) {
        if (!editedFields.has(field)) profileForm[field] = profileValue(profile, field)
    }
}

watch(() => userStore.profile, syncUntouchedFields, { immediate: true, deep: true })

function markEdited(field: ProfileFormField): void {
    editedFields.add(field)
    profileMessage.value = ''
}

const formValueOf = (field: ProfileFormField): string =>
    field === 'name' ? profileForm.name.trim() : profileForm[field]

async function saveProfile(): Promise<void> {
    const confirmed = userStore.profile
    if (confirmed === null || isSavingProfile.value) return
    nameError.value = ''
    profileMessage.value = ''

    if (editedFields.has('name') && profileForm.name.trim() === '') {
        nameError.value = t('account.profile.errorNameRequired')
        return
    }
    // Only what the user edited, and only where it differs from the profile.
    const changes: ProfileChanges = {}
    const sent = new Map<ProfileFormField, string>()
    for (const field of [...editedFields]) {
        const value = formValueOf(field)
        if (value === profileValue(confirmed, field)) {
            editedFields.delete(field)
            continue
        }
        sent.set(field, profileForm[field])
        if (field === 'name') changes.name = value
        else if (field === 'locale') {
            // '' is "no preference"; the select offers only the shipped codes.
            changes.locale = SHIPPED_LOCALE_CODES.find((code) => code === value) ?? null
        } else changes.timeZone = value === '' ? null : value
    }
    if (sent.size === 0) {
        syncUntouchedFields()
        profileMessage.value = t('account.profile.nothingToSave')
        return
    }

    isSavingProfile.value = true
    try {
        const outcome = await profileSave.change(changes)
        if (outcome.status === 'saved') {
            // A field edited again while the request was under way keeps its new text.
            for (const [field, value] of sent) {
                if (profileForm[field] === value) editedFields.delete(field)
            }
            syncUntouchedFields()
            profileMessage.value = t('account.profile.saved')
            return
        }
        if (outcome.status === 'dropped') return
        if (outcome.kind === 'rate_limited') {
            profileMessage.value = t('account.profile.errorRateLimited')
        } else if (outcome.kind === 'validation' && changes.name !== undefined) {
            const [first = outcome.message] = outcome.messages
            nameError.value =
                outcome.messages.find((message) => message.startsWith('name')) ?? first
        } else {
            profileMessage.value = outcome.message || t('account.profile.errorSave')
        }
    } finally {
        isSavingProfile.value = false
    }
}
</script>

<template>
    <AccountSection
        id="profile"
        :title="t('account.profile.title')"
        :description="t('account.sections.profile')"
        data-testid="profile-form"
    >
        <form class="profile-form" novalidate @submit.prevent="saveProfile">
            <UiField
                class="field"
                :label="t('account.profile.name')"
                :error="nameError"
                error-id="profile-name-error"
                error-testid="profile-name-error"
            >
                <template #default="{ describedBy, invalid }">
                    <UiInput
                        v-model="profileForm.name"
                        name="profile-name"
                        autocomplete="name"
                        maxlength="100"
                        :invalid="invalid"
                        :aria-describedby="describedBy"
                        @input="markEdited('name')"
                    />
                </template>
            </UiField>
            <UiField class="field" :label="t('account.profile.language')">
                <UiSelect
                    v-model="profileForm.locale"
                    name="profile-locale"
                    @change="markEdited('locale')"
                >
                    <option value="">{{ t('account.profile.asBrowser') }}</option>
                    <option
                        v-for="option in localeOptions"
                        :key="option.value"
                        :value="option.value"
                    >
                        {{ option.label }}
                    </option>
                </UiSelect>
            </UiField>
            <!-- The label names the select; the search has a name of its own. -->
            <UiField
                class="field"
                :label="t('account.profile.timeZone')"
                control-id="profile-time-zone"
            >
                <UiInput
                    v-model="timeZoneSearch"
                    type="search"
                    name="profile-time-zone-search"
                    :aria-label="t('account.profile.timeZoneSearch')"
                    :placeholder="t('account.profile.timeZoneSearch')"
                />
                <UiSelect
                    id="profile-time-zone"
                    v-model="profileForm.timeZone"
                    name="profile-time-zone"
                    @change="markEdited('timeZone')"
                >
                    <option value="">{{ t('account.profile.asBrowser') }}</option>
                    <option v-for="zone in filteredTimeZones" :key="zone" :value="zone">
                        {{ zone === UTC_TIME_ZONE ? 'UTC' : zone.replace(/_/g, ' ') }}
                    </option>
                </UiSelect>
            </UiField>
            <UiButton variant="primary" type="submit" :loading="isSavingProfile">
                {{ t('account.profile.save') }}
            </UiButton>
            <p v-if="profileMessage" class="form-message" role="status">{{ profileMessage }}</p>
        </form>
    </AccountSection>
</template>

<style scoped src="./account-sections.css"></style>

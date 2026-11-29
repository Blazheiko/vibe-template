<script setup lang="ts">
// feat-287: the form of a knowledge base article, new or edited, with its optional screenshot.
// Mounted while shown; it saves through the admin API and tells the page how it went.
import { ref } from 'vue'
import UiModal from '@/components/ui/UiModal.vue'
import { adminKnowledgeBaseApi } from '@/utils/api'
import type { KnowledgeBaseArticle } from '@/utils/api'

const props = defineProps<{
    /** The article to edit; `null` writes a new one. */
    article: KnowledgeBaseArticle | null
}>()
const emit = defineEmits<{
    /** Saved; `warning` when the article was saved but its screenshot was not. */
    saved: [warning: string | null]
    cancel: []
}>()

const isSaving = ref(false)
const formTitle = ref(props.article?.title ?? '')
const formContent = ref(props.article?.content ?? '')
const formCategory = ref(props.article?.category ?? '')
const formIsActive = ref(props.article?.isActive ?? true)
const formError = ref<string | null>(null)
const screenshotFile = ref<File | null>(null)

function onScreenshotChange(e: Event): void {
    const target = e.target as HTMLInputElement
    screenshotFile.value = target.files?.[0] ?? null
}

async function saveForm(): Promise<void> {
    if (!formTitle.value.trim() || !formContent.value.trim()) {
        formError.value = 'Title and content are required'
        return
    }
    isSaving.value = true
    formError.value = null
    try {
        const payload = {
            title: formTitle.value.trim(),
            content: formContent.value.trim(),
            category: formCategory.value.trim() || undefined,
            isActive: formIsActive.value,
        }
        const saved =
            props.article !== null
                ? await adminKnowledgeBaseApi.update(props.article.id, payload)
                : await adminKnowledgeBaseApi.create(payload)
        if (saved === null) {
            formError.value = 'Failed to save article'
            return
        }
        let warning: string | null = null
        if (screenshotFile.value !== null) {
            const uploaded = await adminKnowledgeBaseApi.uploadScreenshot(
                saved.id,
                screenshotFile.value,
            )
            if (uploaded === null) {
                warning = 'The article was saved, but its screenshot was not uploaded'
            }
        }
        emit('saved', warning)
    } catch (e) {
        formError.value = e instanceof Error ? e.message : 'Failed to save'
    } finally {
        isSaving.value = false
    }
}
</script>

<template>
    <UiModal
        :title="article !== null ? 'Edit Article' : 'New Article'"
        size="lg"
        :busy="isSaving"
        testid="kb-article-form"
        @close="emit('cancel')"
    >
        <div class="kb-form">
            <label class="kb-label">
                Title *
                <input
                    v-model="formTitle"
                    class="kb-input"
                    type="text"
                    placeholder="Article title"
                />
            </label>
            <label class="kb-label">
                Category
                <input
                    v-model="formCategory"
                    class="kb-input"
                    type="text"
                    placeholder="e.g. billing, setup"
                />
            </label>
            <label class="kb-label">
                Content *
                <textarea
                    v-model="formContent"
                    class="kb-textarea"
                    rows="8"
                    placeholder="Article content (Markdown supported)"
                />
            </label>
            <label class="kb-label kb-label--row">
                <input v-model="formIsActive" type="checkbox" />
                Active
            </label>
            <label class="kb-label">
                Screenshot (optional)
                <input
                    type="file"
                    accept="image/*"
                    class="kb-file-input"
                    @change="onScreenshotChange"
                />
            </label>
            <p v-if="formError" class="kb-form-error">{{ formError }}</p>
        </div>
        <template #footer>
            <!-- feat-290: no Cancel while saving (as Escape and the backdrop): the form would go and
                 the page would miss the article saved after all. -->
            <button
                type="button"
                class="btn btn-secondary"
                :disabled="isSaving"
                @click="emit('cancel')"
            >
                Cancel
            </button>
            <button type="button" class="btn btn-primary" :disabled="isSaving" @click="saveForm">
                {{ isSaving ? 'Saving...' : 'Save' }}
            </button>
        </template>
    </UiModal>
</template>

<style scoped>
.kb-form {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-bottom: 14px;
}

.kb-label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    color: var(--text-secondary);
    font-weight: 500;
}

.kb-label--row {
    flex-direction: row;
    align-items: center;
}

.kb-input,
.kb-textarea {
    background-color: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 8px 12px;
    color: var(--text-primary);
    font-size: 14px;
    font-family: inherit;
    outline: none;
    transition: border-color 0.15s;
}

.kb-input:focus,
.kb-textarea:focus {
    border-color: var(--accent-primary);
}

.kb-textarea {
    resize: vertical;
    min-height: 140px;
}

.kb-file-input {
    font-size: 13px;
    color: var(--text-secondary);
}

.kb-form-error {
    color: var(--color-danger);
    font-size: 13px;
    margin: 0;
}

.btn {
    padding: 8px 16px;
    border: 1px solid transparent;
    border-radius: 8px;
    font-size: 13px;
    cursor: pointer;
    font-weight: 500;
}

.btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
}

.btn-primary {
    background-color: var(--accent-color, #a05a72);
    border-color: var(--accent-color, #a05a72);
    color: #fff;
}

.btn-secondary {
    background-color: var(--bg-primary);
    color: var(--text-primary);
    border: 1px solid var(--border-color);
}
</style>

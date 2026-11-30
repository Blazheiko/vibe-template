<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import UiConfirmDialog from '@/components/ui/UiConfirmDialog.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import { adminKnowledgeBaseApi } from '@/utils/api'
import type { KnowledgeBaseArticle } from '@/utils/api'
import KnowledgeBaseArticleForm from '@/components/admin/KnowledgeBaseArticleForm.vue'
import { useKnowledgeBaseInit } from '@/composables/useKnowledgeBaseInit'
import { useUserStore } from '@/stores/user'

// feat-240 (Р10): kb.read sees the list; kb.write edits articles; kb.manage runs the bulk
// provider calls (reindex all, init). The backend refuses the rest anyway.
const userStore = useUserStore()
const { t } = useI18n()
const canWrite = computed(() => userStore.can('kb.write'))
const canManage = computed(() => userStore.can('kb.manage'))
const canReadAudit = computed(() => userStore.can('audit.read'))

const articles = ref<KnowledgeBaseArticle[]>([])
const total = ref(0)
const isLoading = ref(false)
const error = ref<string | null>(null)
// What the last delete, reindex or screenshot action could not do.
const actionError = ref<string | null>(null)

// feat-287: the form is KnowledgeBaseArticleForm; `undefined` while it is closed, `null` for a
// new article, the article for an edit.
const editing = ref<KnowledgeBaseArticle | null | undefined>(undefined)

// Reindex
const isReindexingAll = ref(false)
const reindexResult = ref<string | null>(null)

// feat-287: the initialisation and its progress are useKnowledgeBaseInit's.
const { initStatus, initError, isInitStarting, isInitRunning, showInitProgress, startInit } =
    useKnowledgeBaseInit(loadArticles)
// feat-301: the state of the initialisation as a badge.
const INIT_STATE_TONES = {
    idle: 'neutral',
    running: 'accent',
    completed: 'success',
    failed: 'danger',
} as const
const initStateTone = computed(() =>
    initStatus.value === null ? 'neutral' : INIT_STATE_TONES[initStatus.value.state],
)
// A list that failed to load is not an empty knowledge base: no offer to initialise it.
const showInitButton = computed(
    () => !isLoading.value && error.value === null && total.value === 0 && !isInitRunning.value,
)

async function loadArticles(): Promise<void> {
    isLoading.value = true
    error.value = null
    try {
        const result = await adminKnowledgeBaseApi.getAll({ limit: 100 })
        articles.value = result.items
        total.value = result.total
    } catch (e) {
        error.value = e instanceof Error ? e.message : 'Failed to load'
    } finally {
        isLoading.value = false
    }
}

function openCreate(): void {
    editing.value = null
}

function openEdit(article: KnowledgeBaseArticle): void {
    editing.value = article
}

async function onSaved(warning: string | null): Promise<void> {
    editing.value = undefined
    actionError.value = warning
    await loadArticles()
}

// feat-283: the app's own confirmation instead of window.confirm(); the dialog waits (busy)
// while the article is deleted.
const pendingDelete = ref<KnowledgeBaseArticle | null>(null)
const isDeleting = ref(false)

function deleteArticle(article: KnowledgeBaseArticle): void {
    pendingDelete.value = article
}

async function confirmDelete(): Promise<void> {
    const article = pendingDelete.value
    if (article === null) return
    isDeleting.value = true
    try {
        const deleted = await adminKnowledgeBaseApi.delete(article.id)
        actionError.value = deleted ? null : `Failed to delete "${article.title}"`
        await loadArticles()
    } finally {
        isDeleting.value = false
        pendingDelete.value = null
    }
}

async function reindexArticle(article: KnowledgeBaseArticle): Promise<void> {
    const reindexed = await adminKnowledgeBaseApi.reindex(article.id)
    actionError.value = reindexed ? null : `Failed to reindex "${article.title}"`
    await loadArticles()
}

async function reindexAll(): Promise<void> {
    isReindexingAll.value = true
    reindexResult.value = null
    try {
        const result = await adminKnowledgeBaseApi.reindexAll()
        if (result === null) {
            actionError.value = 'Failed to reindex the knowledge base'
            return
        }
        actionError.value = null
        const failed =
            result.failed.length > 0
                ? `, ${String(result.failed.length)} failed (ids: ${result.failed.join(', ')})`
                : ''
        reindexResult.value = `Indexed ${String(result.indexed)} article(s)${failed}`
        await loadArticles()
    } finally {
        isReindexingAll.value = false
    }
}

async function deleteScreenshot(article: KnowledgeBaseArticle): Promise<void> {
    const updated = await adminKnowledgeBaseApi.deleteScreenshot(article.id)
    actionError.value =
        updated === null ? `Failed to delete the screenshot of "${article.title}"` : null
    await loadArticles()
}

onMounted(() => {
    void loadArticles()
})
</script>

<template>
    <div class="admin-page kb-view">
        <UiPageHeader title="Knowledge Base">
            <template v-if="canManage || canWrite" #actions>
                <UiButton
                    v-if="canManage"
                    size="sm"
                    :disabled="isReindexingAll"
                    @click="reindexAll"
                >
                    {{ isReindexingAll ? 'Reindexing...' : 'Reindex All' }}
                </UiButton>
                <UiButton
                    v-if="showInitButton && canManage"
                    size="sm"
                    :disabled="isInitStarting"
                    @click="startInit"
                >
                    {{ isInitStarting ? 'Starting...' : 'Init' }}
                </UiButton>
                <UiButton v-if="canWrite" size="sm" variant="primary" @click="openCreate">
                    + New Article
                </UiButton>
            </template>
        </UiPageHeader>

        <p v-if="reindexResult" class="kb-reindex-result">{{ reindexResult }}</p>
        <p v-if="initError" class="kb-error">{{ initError }}</p>
        <p v-if="actionError" class="kb-error" role="alert">{{ actionError }}</p>

        <div v-if="showInitProgress" class="kb-init-card" :class="`is-${initStatus?.state}`">
            <div class="kb-init-head">
                <div>
                    <h3 class="kb-init-title">Initialization</h3>
                    <p class="kb-init-subtitle">
                        {{
                            initStatus?.message ??
                            'Importing knowledge base articles from docs/support-knowledge-base'
                        }}
                    </p>
                </div>
                <UiBadge :tone="initStateTone" class="kb-init-state">
                    {{ initStatus?.state }}
                </UiBadge>
            </div>

            <div class="kb-progress-bar">
                <div
                    class="kb-progress-fill"
                    :style="{ width: `${initStatus?.progressPercent ?? 0}%` }"
                />
            </div>

            <div class="kb-init-stats">
                <span
                    >{{ initStatus?.processedFiles ?? 0 }} /
                    {{ initStatus?.totalFiles ?? 0 }} files</span
                >
                <span>{{ initStatus?.createdArticles ?? 0 }} created</span>
                <span v-if="(initStatus?.failedFiles ?? 0) > 0"
                    >{{ initStatus?.failedFiles ?? 0 }} failed</span
                >
                <span>{{ initStatus?.progressPercent ?? 0 }}%</span>
            </div>

            <p v-if="initStatus?.currentFile" class="kb-init-current">
                Current file: {{ initStatus.currentFile }}
            </p>
        </div>

        <div v-if="isLoading" class="admin-page__state">Loading...</div>
        <p v-else-if="error" class="kb-error" role="alert">{{ error }}</p>

        <div v-else class="table-wrap">
            <table class="admin-table">
                <thead>
                    <tr>
                        <th>Title</th>
                        <th>Category</th>
                        <th>Active</th>
                        <th>Indexed</th>
                        <th>Screenshot</th>
                        <th>Actions</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="article in articles" :key="article.id">
                        <td class="kb-title-cell">{{ article.title }}</td>
                        <td>{{ article.category ?? '—' }}</td>
                        <td>
                            <UiBadge :tone="article.isActive ? 'success' : 'neutral'">
                                {{ article.isActive ? 'Yes' : 'No' }}
                            </UiBadge>
                        </td>
                        <td>
                            <UiBadge :tone="article.embeddingIndexed ? 'success' : 'warning'">
                                {{ article.embeddingIndexed ? 'Yes' : 'No' }}
                            </UiBadge>
                        </td>
                        <td>
                            <UiBadge>{{ article.hasScreenshot ? 'Yes' : 'No' }}</UiBadge>
                        </td>
                        <td>
                            <div class="kb-actions-cell">
                                <button
                                    v-if="canWrite"
                                    class="btn-xs btn-secondary"
                                    @click="openEdit(article)"
                                >
                                    Edit
                                </button>
                                <button
                                    v-if="canWrite"
                                    class="btn-xs btn-secondary"
                                    @click="reindexArticle(article)"
                                >
                                    Reindex
                                </button>
                                <button
                                    v-if="canWrite && article.hasScreenshot"
                                    class="btn-xs btn-danger"
                                    @click="deleteScreenshot(article)"
                                >
                                    Del Screenshot
                                </button>
                                <button
                                    v-if="canWrite"
                                    class="btn-xs btn-danger"
                                    @click="deleteArticle(article)"
                                >
                                    Delete
                                </button>
                                <!-- feat-235: the change history of this article in the audit log. -->
                                <router-link
                                    v-if="canReadAudit"
                                    class="btn-xs btn-secondary"
                                    :to="{
                                        path: '/admin/audit-log',
                                        query: { targetType: 'kb_article', targetId: article.id },
                                    }"
                                >
                                    History
                                </router-link>
                            </div>
                        </td>
                    </tr>
                    <tr v-if="articles.length === 0">
                        <td colspan="6" class="empty-row">No articles yet</td>
                    </tr>
                </tbody>
            </table>
            <p class="kb-count">Total: {{ total }}</p>
        </div>

        <KnowledgeBaseArticleForm
            v-if="editing !== undefined"
            :article="editing"
            @saved="onSaved"
            @cancel="editing = undefined"
        />

        <UiConfirmDialog
            v-if="pendingDelete"
            :title="t('adminKb.deleteTitle')"
            :text="t('adminKb.deleteText', { title: pendingDelete.title })"
            :confirm-label="t('adminKb.deleteConfirm')"
            :cancel-label="t('common.cancel')"
            variant="danger"
            :busy="isDeleting"
            @confirm="confirmDelete"
            @cancel="pendingDelete = null"
        />
    </div>
</template>

<style scoped>
/* feat-301 (story 62): the page column, the table card and the cells are in assets/admin.css. */
.kb-reindex-result {
    margin: 0 0 var(--space-3);
    color: var(--text-primary);
    font-size: var(--font-size-sm);
}

.kb-error {
    margin: 0 0 var(--space-3);
    color: var(--danger-text);
}

.kb-init-card {
    margin-bottom: var(--space-4);
    padding: var(--space-4);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-card);
    background-color: var(--surface-1);
}

.kb-init-card.is-running {
    border-color: var(--accent-color);
}

.kb-init-card.is-completed {
    border-color: var(--success-color);
}

.kb-init-card.is-failed {
    border-color: var(--danger-color);
}

.kb-init-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-4);
    margin-bottom: var(--space-3);
}

.kb-init-title {
    margin: 0 0 var(--space-1);
    font-size: var(--font-size-md);
    color: var(--text-primary);
}

.kb-init-subtitle {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
}

.kb-init-state {
    text-transform: capitalize;
}

.kb-progress-bar {
    width: 100%;
    height: 10px;
    overflow: hidden;
    border-radius: var(--radius-full);
    background-color: var(--surface-2);
}

.kb-progress-fill {
    height: 100%;
    background-color: var(--accent-color);
    transition: width var(--duration-base) var(--ease-standard);
}

.kb-init-stats {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin-top: var(--space-2);
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
}

.kb-init-current {
    margin: var(--space-2) 0 0;
    font-size: var(--font-size-xs);
    color: var(--text-primary);
}

.kb-title-cell {
    max-width: 260px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.kb-actions-cell {
    display: flex;
    gap: var(--space-2);
    flex-wrap: wrap;
}

.kb-count {
    margin: 0;
    padding: var(--space-3) var(--space-4);
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
}

.btn-xs {
    display: inline-flex;
    align-items: center;
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background-color: transparent;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    text-decoration: none;
    cursor: pointer;
}

.btn-xs:hover {
    background-color: var(--surface-2);
}

.btn-xs:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

.btn-xs.btn-danger {
    border-color: var(--danger-color);
    color: var(--danger-text);
}
</style>

<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import UiConfirmDialog from '@/components/ui/UiConfirmDialog.vue'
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
    <div class="kb-view">
        <div class="kb-header">
            <h2 class="kb-heading">Knowledge Base</h2>
            <div class="kb-header-actions">
                <button
                    v-if="canManage"
                    class="btn btn-secondary"
                    :disabled="isReindexingAll"
                    @click="reindexAll"
                >
                    {{ isReindexingAll ? 'Reindexing...' : 'Reindex All' }}
                </button>
                <button
                    v-if="showInitButton && canManage"
                    class="btn btn-secondary"
                    :disabled="isInitStarting"
                    @click="startInit"
                >
                    {{ isInitStarting ? 'Starting...' : 'Init' }}
                </button>
                <button v-if="canWrite" class="btn btn-primary" @click="openCreate">
                    + New Article
                </button>
            </div>
        </div>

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
                <span class="kb-init-state">{{ initStatus?.state }}</span>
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

        <div v-if="isLoading" class="kb-loading">Loading...</div>
        <p v-else-if="error" class="kb-error" role="alert">{{ error }}</p>

        <div v-else class="kb-table-wrap">
            <table class="kb-table">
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
                        <td>{{ article.isActive ? 'Yes' : 'No' }}</td>
                        <td>{{ article.embeddingIndexed ? 'Yes' : 'No' }}</td>
                        <td>{{ article.hasScreenshot ? 'Yes' : 'No' }}</td>
                        <td class="kb-actions-cell">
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
                        </td>
                    </tr>
                    <tr v-if="articles.length === 0">
                        <td colspan="6" class="kb-empty">No articles yet</td>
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
.kb-view {
    padding: 24px;
    max-width: 1100px;
}

.kb-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 16px;
}

.kb-heading {
    font-size: 20px;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
}

.kb-header-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
}

.kb-reindex-result {
    font-size: 13px;
    color: var(--color-success, #2e7d52);
    margin-bottom: 12px;
}

.kb-init-card {
    margin-bottom: 16px;
    padding: 16px;
    border: 1px solid var(--border-color);
    border-radius: 14px;
    background: var(--bg-secondary);
}

.kb-init-card.is-running {
    border-color: var(--accent-color, #a05a72);
}

.kb-init-card.is-completed {
    border-color: var(--color-success, #2e7d52);
}

.kb-init-card.is-failed {
    border-color: var(--color-danger, #b83232);
}

.kb-init-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 12px;
}

.kb-init-title {
    margin: 0 0 4px;
    font-size: 16px;
    color: var(--text-primary);
}

.kb-init-subtitle {
    margin: 0;
    font-size: 13px;
    color: var(--text-secondary);
}

.kb-init-state {
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    font-size: 12px;
    text-transform: capitalize;
    color: var(--text-primary);
}

.kb-progress-bar {
    width: 100%;
    height: 10px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
}

.kb-progress-fill {
    height: 100%;
    background: linear-gradient(90deg, var(--accent-color, #a05a72), var(--accent-hover, #8b4f64));
    transition: width 0.2s ease;
}

.kb-init-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 10px;
    font-size: 12px;
    color: var(--text-secondary);
}

.kb-init-current {
    margin: 10px 0 0;
    font-size: 12px;
    color: var(--text-primary);
}

.kb-loading {
    color: var(--text-secondary);
    padding: 24px 0;
}

.kb-error {
    color: var(--color-danger);
}

.kb-table-wrap {
    overflow-x: auto;
}

.kb-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
}

.kb-table th,
.kb-table td {
    padding: 10px 12px;
    text-align: left;
    border-bottom: 1px solid var(--border-color);
}

.kb-table th {
    color: var(--text-secondary);
    font-weight: 500;
    background-color: var(--bg-secondary);
}

.kb-title-cell {
    max-width: 260px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.kb-actions-cell {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
}

.kb-empty {
    color: var(--text-secondary);
    text-align: center;
    padding: 24px;
}

.kb-count {
    font-size: 12px;
    color: var(--text-secondary);
    margin-top: 8px;
}

.btn {
    padding: 8px 16px;
    border: 1px solid transparent;
    border-radius: 8px;
    font-size: 13px;
    cursor: pointer;
    font-weight: 500;
    transition:
        background-color 0.15s,
        border-color 0.15s,
        color 0.15s,
        opacity 0.15s;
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

.btn-primary:hover:not(:disabled) {
    background-color: var(--accent-hover, #8b4f64);
    border-color: var(--accent-hover, #8b4f64);
}

.btn-secondary {
    background-color: var(--bg-primary);
    color: var(--text-primary);
    border: 1px solid var(--border-color);
}

.btn-secondary:hover:not(:disabled) {
    border-color: var(--accent-color, #a05a72);
    color: var(--accent-color, #a05a72);
}

.btn-xs {
    padding: 4px 10px;
    border: none;
    border-radius: 6px;
    font-size: 12px;
    cursor: pointer;
    font-weight: 500;
}

.btn-xs.btn-secondary {
    background-color: var(--bg-primary);
    color: var(--text-primary);
    border: 1px solid var(--border-color);
}

.btn-xs.btn-danger {
    background-color: transparent;
    color: var(--color-danger, #b83232);
    border: 1px solid var(--color-danger, #b83232);
}
</style>

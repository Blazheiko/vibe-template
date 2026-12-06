<script setup lang="ts">
// feat-287: the logic of the conversation is useSupportChat; this is its markup.
// feat-300 (story 61): the page header, the conversation in a card, skeleton messages while the
// history loads and an empty state. The route has `meta.ownScroll` (feat-350, Р3): the page fills
// the height under the header, the window does not scroll and only the messages do, so the input
// stays in the window.
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { supportContracts } from 'shared/contracts'
import { contractUrl } from '@/utils/api-client'
import { SUPPORT_MESSAGE_MAX_LENGTH } from 'shared/limits'
import { useSupportChat } from '@/composables/useSupportChat'
import UiButton from '@/components/ui/UiButton.vue'
import UiEmptyState from '@/components/ui/UiEmptyState.vue'
import UiIcon from '@/components/ui/UiIcon.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiSkeleton from '@/components/ui/UiSkeleton.vue'

/** The shapes of the skeleton conversation: who speaks, how wide and how tall the bubble is. */
const SKELETON_MESSAGES = [
    { role: 'assistant', width: '55%', height: '3.5rem' },
    { role: 'user', width: '38%', height: '2.5rem' },
    { role: 'assistant', width: '68%', height: '5rem' },
    { role: 'user', width: '30%', height: '2.5rem' },
] as const

const { t } = useI18n()
const chatContainer = ref<HTMLElement | null>(null)
const {
    store,
    textInput,
    isSending,
    isOpeningChat,
    displayMessages,
    streamingText,
    isStreaming,
    isEmptyState,
    openChat,
    sendMessage,
    resendMessage,
    discardMessage,
    showEarlier,
    handleKeydown,
    clearHistory,
} = useSupportChat(chatContainer)

function messageText(content: string): string {
    return content.replace(/\[screenshot:\d+\]/g, '').trim()
}

function hideOnError(e: Event): void {
    ;(e.target as HTMLImageElement).style.display = 'none'
}
</script>

<template>
    <div class="support-view">
        <UiPageHeader
            class="support-header"
            :title="t('support.title')"
            :subtitle="t('support.subtitle')"
        >
            <template #actions>
                <UiButton
                    size="sm"
                    class="support-clear"
                    :title="t('support.clearHistory')"
                    @click="clearHistory"
                >
                    <UiIcon name="trash" :size="16" />
                    <span>{{ t('support.clearHistory') }}</span>
                </UiButton>
            </template>
        </UiPageHeader>

        <section class="support-panel">
            <div ref="chatContainer" class="support-messages">
                <div
                    v-if="store.isLoadingHistory"
                    class="support-skeleton"
                    role="status"
                    aria-busy="true"
                    data-testid="support-loading"
                >
                    <span class="visually-hidden">{{ t('support.loadingHistory') }}</span>
                    <div
                        v-for="(bubble, index) in SKELETON_MESSAGES"
                        :key="index"
                        class="skeleton-message"
                        :class="bubble.role"
                    >
                        <UiSkeleton
                            shape="block"
                            class="skeleton-bubble"
                            :width="bubble.width"
                            :height="bubble.height"
                        />
                    </div>
                </div>

                <div v-else-if="isEmptyState" class="support-state">
                    <UiEmptyState
                        :title="t('support.emptyTitle')"
                        :description="t('support.emptyDescription')"
                        data-testid="support-empty"
                    >
                        <template #icon><UiIcon name="message-circle" :size="28" /></template>
                        <template #actions>
                            <UiButton
                                variant="primary"
                                size="lg"
                                class="support-start-btn"
                                :disabled="isOpeningChat"
                                @click="openChat"
                            >
                                <UiIcon name="message-circle" :size="18" />
                                <span>{{
                                    isOpeningChat ? t('support.opening') : t('support.start')
                                }}</span>
                            </UiButton>
                        </template>
                    </UiEmptyState>
                </div>

                <template v-else>
                    <div v-if="store.hasMoreHistory" class="support-earlier">
                        <UiButton
                            variant="ghost"
                            size="sm"
                            :disabled="store.isLoadingEarlier"
                            @click="showEarlier"
                        >
                            {{
                                store.isLoadingEarlier
                                    ? t('support.loadingEarlier')
                                    : t('support.loadEarlier')
                            }}
                        </UiButton>
                    </div>
                    <div
                        v-for="msg in displayMessages"
                        :key="msg.id"
                        class="support-message"
                        :class="[
                            msg.role,
                            { unconfirmed: store.deliveryOf(msg.id) === 'unconfirmed' },
                        ]"
                    >
                        <div class="message-bubble">
                            <p class="message-text">{{ messageText(msg.content) }}</p>
                            <div
                                v-if="msg.screenshots && msg.screenshots.length > 0"
                                class="message-screenshots"
                            >
                                <img
                                    v-for="articleId in msg.screenshots"
                                    :key="articleId"
                                    :src="
                                        contractUrl(supportContracts.screenshot, {
                                            params: { articleId },
                                        })
                                    "
                                    class="message-screenshot"
                                    alt="Screenshot"
                                    @error="hideOnError"
                                />
                            </div>
                        </div>
                        <div
                            v-if="store.deliveryOf(msg.id) === 'unconfirmed'"
                            class="message-delivery"
                            data-testid="support-unconfirmed"
                        >
                            <span role="status">{{ t('support.unconfirmed') }}</span>
                            <UiButton
                                variant="ghost"
                                size="sm"
                                data-testid="support-unconfirmed-retry"
                                :disabled="isSending"
                                @click="resendMessage(msg.id)"
                            >
                                {{ t('support.sendAgain') }}
                            </UiButton>
                            <UiButton
                                variant="ghost"
                                size="sm"
                                data-testid="support-unconfirmed-discard"
                                @click="discardMessage(msg.id)"
                            >
                                {{ t('support.discard') }}
                            </UiButton>
                        </div>
                    </div>

                    <div v-if="isStreaming" class="support-message assistant">
                        <div class="message-bubble">
                            <p class="message-text">
                                {{ streamingText }}<span class="cursor">|</span>
                            </p>
                        </div>
                    </div>

                    <div v-if="isSending && !isStreaming" class="support-message assistant">
                        <div class="message-bubble typing-indicator"><span /><span /><span /></div>
                    </div>
                </template>
            </div>

            <div v-if="store.error" class="support-error" role="alert">{{ store.error }}</div>

            <div v-if="!isEmptyState" class="support-input-shell">
                <div class="support-input-area">
                    <textarea
                        v-model="textInput"
                        class="support-input"
                        :placeholder="t('support.inputPlaceholder')"
                        :aria-label="t('support.inputPlaceholder')"
                        rows="1"
                        :maxlength="SUPPORT_MESSAGE_MAX_LENGTH"
                        :disabled="isSending"
                        @keydown="handleKeydown"
                    />
                    <UiButton
                        variant="primary"
                        class="support-send-btn"
                        :aria-label="t('support.send')"
                        :disabled="isSending || !textInput.trim()"
                        @click="sendMessage()"
                    >
                        <UiIcon name="send" :size="20" />
                    </UiButton>
                </div>
                <div
                    v-if="textInput.length >= SUPPORT_MESSAGE_MAX_LENGTH * 0.8"
                    class="support-counter"
                    :class="{ full: textInput.length >= SUPPORT_MESSAGE_MAX_LENGTH }"
                >
                    {{ textInput.length }} / {{ SUPPORT_MESSAGE_MAX_LENGTH }}
                </div>
            </div>
        </section>
    </div>
</template>

<style scoped>
.support-view {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 60rem;
    height: 100%;
    min-height: 0;
    margin: 0 auto;
    padding: var(--space-6) var(--space-6) var(--space-5);
    color: var(--text-primary);
}

.support-header {
    flex-shrink: 0;
    margin-bottom: var(--space-4);
}

.support-panel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background-color: var(--surface-1);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-xs);
}

.support-messages {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-5);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.support-earlier {
    display: flex;
    justify-content: center;
    padding-bottom: var(--space-2);
}

.support-state {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
}

.support-skeleton {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.support-message,
.skeleton-message {
    display: flex;
}

.support-message.user,
.skeleton-message.user {
    justify-content: flex-end;
}

/* A message whose delivery is not confirmed: the bubble, and under it what can be done. */
.support-message.unconfirmed {
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-1);
}

.support-message.unconfirmed .message-bubble {
    opacity: 0.7;
}

.message-delivery {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
}

.skeleton-bubble {
    border-radius: var(--radius-card);
}

.message-bubble {
    max-width: min(46rem, 82%);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-card);
}

.support-message.user .message-bubble {
    background-color: var(--accent-color);
    color: var(--on-accent);
    border-bottom-right-radius: var(--space-1);
}

.support-message.assistant .message-bubble {
    background-color: var(--surface-2);
    color: var(--text-primary);
    border-bottom-left-radius: var(--space-1);
}

.message-text {
    margin: 0;
    font-size: var(--font-size-base);
    line-height: var(--line-height-base);
    white-space: pre-wrap;
    word-break: break-word;
}

.message-screenshots {
    margin-top: var(--space-3);
    display: grid;
    gap: var(--space-2);
}

.message-screenshot {
    display: block;
    width: 100%;
    max-width: 420px;
    border-radius: var(--radius-control);
    border: 1px solid var(--border-subtle);
}

.typing-indicator {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.typing-indicator span {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--text-secondary);
    animation: supportTyping 1s infinite ease-in-out;
}

.typing-indicator span:nth-child(2) {
    animation-delay: 0.15s;
}

.typing-indicator span:nth-child(3) {
    animation-delay: 0.3s;
}

.cursor {
    animation: supportBlink 1s steps(1) infinite;
}

.support-error {
    flex-shrink: 0;
    margin: 0 var(--space-5) var(--space-4);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-control);
    border: 1px solid color-mix(in srgb, var(--danger-color) 30%, transparent);
    background-color: var(--danger-bg);
    color: var(--danger-text);
    font-size: var(--font-size-base);
}

.support-input-shell {
    flex-shrink: 0;
    border-top: 1px solid var(--border-subtle);
}

.support-input-area {
    display: flex;
    align-items: flex-end;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-5);
}

.support-input {
    flex: 1;
    min-height: 3rem;
    max-height: 10rem;
    resize: none;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background-color: var(--surface-0);
    color: var(--text-primary);
    font: inherit;
    font-size: var(--font-size-base);
    line-height: var(--line-height-snug);
    outline: none;
    transition:
        border-color var(--duration-fast) var(--ease-standard),
        box-shadow var(--duration-fast) var(--ease-standard);
}

.support-input:focus {
    border-color: var(--accent-color);
    box-shadow: 0 0 0 3px var(--accent-light);
}

.support-input:disabled {
    opacity: 0.7;
}

.support-send-btn {
    width: 3rem;
    min-height: 3rem;
    padding: 0;
}

.support-counter {
    padding: 0 var(--space-5) var(--space-3);
    text-align: right;
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
}

.support-counter.full {
    color: var(--danger-text);
}

@keyframes supportTyping {
    0%,
    80%,
    100% {
        transform: scale(0.8);
        opacity: 0.4;
    }

    40% {
        transform: scale(1);
        opacity: 1;
    }
}

@keyframes supportBlink {
    50% {
        opacity: 0;
    }
}

@media (prefers-reduced-motion: reduce) {
    .typing-indicator span,
    .cursor {
        animation: none;
    }
}

@media (max-width: 767.98px) {
    .support-view {
        padding: var(--space-4) var(--space-3) var(--space-3);
    }

    .support-header {
        margin-bottom: var(--space-3);
    }

    .support-header :deep(.ui-page-header__subtitle) {
        display: none;
    }

    .support-clear span {
        display: none;
    }

    .support-messages {
        padding: var(--space-4);
    }

    .message-bubble {
        max-width: 92%;
    }

    .support-input-area {
        gap: var(--space-2);
        padding: var(--space-3) var(--space-4);
    }
}
</style>

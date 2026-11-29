import { computed, onMounted, onUnmounted, ref } from 'vue'
import { adminKnowledgeBaseApi } from '@/utils/api'
import type { KnowledgeBaseInitStatus } from '@/utils/api'

/**
 * feat-287: the initialisation of the knowledge base from docs/support-knowledge-base — start
 * it, follow its progress (polled every second while it runs, also when the page opens on a
 * running one), stop following when the page goes.
 *
 * @param onFinished runs when a run this page followed ends (the list changed)
 */
export function useKnowledgeBaseInit(onFinished: () => Promise<void>) {
    const initStatus = ref<KnowledgeBaseInitStatus | null>(null)
    const initError = ref<string | null>(null)
    const isInitStarting = ref(false)
    let initPollTimer: number | null = null
    // feat-290: a status that answers after the page is gone starts no polling and reloads
    // nothing.
    let active = true

    const isInitRunning = computed(() => initStatus.value?.state === 'running')
    const showInitProgress = computed(
        () => initStatus.value !== null && initStatus.value.state !== 'idle',
    )

    function stopInitPolling(): void {
        if (initPollTimer !== null) {
            window.clearInterval(initPollTimer)
            initPollTimer = null
        }
    }

    async function refreshInitStatus(): Promise<void> {
        const status = await adminKnowledgeBaseApi.getInitStatus()
        if (status === null || !active) return

        const previousState = initStatus.value?.state
        initStatus.value = status

        if (status.state === 'completed' || status.state === 'failed') {
            stopInitPolling()
            if (previousState === 'running') {
                await onFinished()
            }
        }
    }

    function startInitPolling(): void {
        stopInitPolling()
        if (!active) return
        initPollTimer = window.setInterval(() => {
            void refreshInitStatus()
        }, 1000)
    }

    async function startInit(): Promise<void> {
        if (isInitStarting.value || isInitRunning.value) return

        isInitStarting.value = true
        initError.value = null

        try {
            const result = await adminKnowledgeBaseApi.startInit()
            // feat-291: the page went while the start was asked for: nothing to show.
            if (!active) return
            if (!result.ok) {
                initStatus.value = result.status
                initError.value = result.message
                return
            }

            initStatus.value = result.status
            startInitPolling()
            await refreshInitStatus()
        } finally {
            isInitStarting.value = false
        }
    }

    onMounted(() => {
        void refreshInitStatus().then(() => {
            if (initStatus.value?.state === 'running') {
                startInitPolling()
            }
        })
    })

    onUnmounted(() => {
        active = false
        stopInitPolling()
    })

    return { initStatus, initError, isInitStarting, isInitRunning, showInitProgress, startInit }
}

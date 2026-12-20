import { env } from 'node:process'

import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'

import { EMBEDDING_COLUMN_DIMENSIONS } from '../database/embedding-dimensions.js'

export const AI_TEXT_DRIVERS = ['openai', 'xai', 'mistral'] as const
export type AiTextDriver = (typeof AI_TEXT_DRIVERS)[number]

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts). An empty API key
// switches its provider off: a call to it fails with a clear error, the server still starts.
export const AI_ENV_SPEC = declareEnv({
    AI_TEXT_DRIVER: 'default',
    AI_REQUEST_TIMEOUT_MS: 'default',
    AI_USAGE_STORE_PROMPTS: 'default',
    AI_USAGE_PROMPT_RETENTION_DAYS: 'default',
    PROMPT_CACHE_TTL_MS: 'default',
    AI_SUPPORT_DAILY_TOKEN_BUDGET: 'default',
    AI_SUPPORT_PROMPT_ALLOWANCE_TOKENS: 'default',
    OPENAI_API_KEY: 'disable',
    OPENAI_CHAT_MODEL: 'default',
    OPENAI_CHAT_API_URL: 'default',
    OPENAI_EMBEDDING_MODEL: 'default',
    OPENAI_EMBEDDING_DIMENSIONS: 'default',
    XAI_API_KEY: 'disable',
    XAI_CHAT_MODEL: 'default',
    MISTRAL_API_KEY: 'disable',
    MISTRAL_TEXT_MODEL: 'default',
})

const reader = createEnvReader(env, AI_ENV_SPEC)

// An unknown driver is an error, not a silent fallback to another provider.
const readTextDriver = (): AiTextDriver => {
    const raw = reader.optional('AI_TEXT_DRIVER')
    if (raw === undefined) return 'openai'
    if ((AI_TEXT_DRIVERS as readonly string[]).includes(raw)) return raw as AiTextDriver
    reader.report(`AI_TEXT_DRIVER must be one of ${AI_TEXT_DRIVERS.join(', ')}, got "${raw}"`)
    return 'openai'
}

// The embedding column has a fixed size.
const readEmbeddingDimensions = (): number => {
    const raw = reader.optional('OPENAI_EMBEDDING_DIMENSIONS')
    if (raw === undefined) return EMBEDDING_COLUMN_DIMENSIONS
    const value = Number(raw)
    if (value !== EMBEDDING_COLUMN_DIMENSIONS) {
        reader.report(
            `OPENAI_EMBEDDING_DIMENSIONS must be ${String(EMBEDDING_COLUMN_DIMENSIONS)} to match ` +
                `support_knowledge_base.embedding, got "${raw}" (another size needs a column migration and a reindex)`,
        )
        return EMBEDDING_COLUMN_DIMENSIONS
    }
    return value
}

const aiConfig = Object.freeze({
    drivers: {
        text: readTextDriver(),
    },
    // Upper bound for one provider call.
    requestTimeoutMs: reader.int('AI_REQUEST_TIMEOUT_MS', 60_000, { min: 1000 }),
    // What llm_text_usage keeps of a prompt. The usage log is an audit of tokens
    // and cost; a prompt holds what the user wrote (for the support chat, also their history),
    // so by default only its SHA-256 and its length are kept. The text is opt-in, and then
    // `llm:purge-prompts` removes what is older than the retention.
    usage: {
        storePrompts: reader.bool('AI_USAGE_STORE_PROMPTS', false),
        promptRetentionDays: reader.int('AI_USAGE_PROMPT_RETENTION_DAYS', 30, { min: 1 }),
    },
    // Prompts are cached per process; other instances see an update within this time.
    promptCacheTtlMs: reader.int('PROMPT_CACHE_TTL_MS', 60_000, { min: 1000 }),
    // Tokens a user's support chat may spend per UTC day (ADR 0003). 0 switches the budget
    // off, which production-like environments refuse at startup.
    supportDailyTokenBudget: reader.int('AI_SUPPORT_DAILY_TOKEN_BUDGET', 200_000, { min: 0 }),
    // What a reply may add to the message itself: system prompt, knowledge-base context and
    // chat history, whose size is not known when the message is admitted.
    supportPromptAllowanceTokens: reader.int('AI_SUPPORT_PROMPT_ALLOWANCE_TOKENS', 8_000, {
        min: 0,
    }),
    providers: {
        openai: {
            apiKey: reader.string('OPENAI_API_KEY', ''),
            chatModel: reader.string('OPENAI_CHAT_MODEL', 'gpt-5.4-mini'),
            chatApiUrl: reader.string(
                'OPENAI_CHAT_API_URL',
                'https://api.openai.com/v1/chat/completions',
            ),
        },
        xai: {
            apiKey: reader.string('XAI_API_KEY', ''),
            chatModel: reader.string('XAI_CHAT_MODEL', 'grok-4.3'),
        },
        mistralai: {
            apiKey: reader.string('MISTRAL_API_KEY', ''),
            textModel: reader.string('MISTRAL_TEXT_MODEL', 'mistral-medium-latest'),
        },
    },
    openaiEmbedding: {
        apiKey: reader.string('OPENAI_API_KEY', ''),
        model: reader.string('OPENAI_EMBEDDING_MODEL', 'text-embedding-3-small'),
        dimensions: readEmbeddingDimensions(),
    },
    // Last: the reads above have run, so the reader holds every problem.
    configError: reader.error,
})

export default aiConfig

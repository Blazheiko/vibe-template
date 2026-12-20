import { env } from 'node:process'
import { isAppLocaleCode } from 'shared/enums'
import { PRODUCT } from 'shared/product'
import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts).
export const SUPPORT_ENV_SPEC = declareEnv({
    SUPPORT_DEFAULT_LANGUAGE: 'default',
    SUPPORT_EMBEDDING_BATCH_SIZE: 'default',
    SUPPORT_SEARCH_MAX_DISTANCE: 'default',
})

const reader = createEnvReader(env, SUPPORT_ENV_SPEC)

// Language of the Support AI answers when the client does not send one.
const readDefaultLanguage = (): string => {
    const raw = reader.optional('SUPPORT_DEFAULT_LANGUAGE')?.toLowerCase()
    if (raw === undefined) return 'en'
    if (isAppLocaleCode(raw)) return raw
    reader.report(`SUPPORT_DEFAULT_LANGUAGE must be one of the app locale codes, got "${raw}"`)
    return 'en'
}

// Cosine distance (pgvector <=>, 0..2): articles farther than this are not used
// as context. Not calibrated on real embeddings.
const readMaxDistance = (): number => {
    const raw = reader.optional('SUPPORT_SEARCH_MAX_DISTANCE')
    if (raw === undefined) return 0.8
    const value = Number(raw)
    if (!Number.isFinite(value) || value <= 0 || value > 2) {
        reader.report(`SUPPORT_SEARCH_MAX_DISTANCE must be a number in (0, 2], got "${raw}"`)
        return 0.8
    }
    return value
}

const supportConfig = Object.freeze({
    defaultLanguage: readDefaultLanguage(),
    embeddingBatchSize: reader.int('SUPPORT_EMBEDDING_BATCH_SIZE', 50, { min: 1, max: 2048 }),
    searchMaxDistance: readMaxDistance(),
    defaultSystemPrompt: `You are a technical support agent for the ${PRODUCT.name} application.
Your task is to help users understand the application's features.

RULES:
- Answer ONLY based on the provided knowledge base context
- If the context does not contain information about the question, honestly say you do not know and suggest contacting support by email: ${PRODUCT.supportEmail}
- Respond in the user's native language unless the user explicitly asks for another language
- Be polite and specific
- If a relevant article has a screenshot, insert [screenshot:{article_id}] in the response at an appropriate place
- Do not invent features that are not in the context
- Keep answers concise and actionable

KNOWLEDGE BASE CONTEXT:
{context}`,

    defaultFirstChatPrompt: `Greet the user. Introduce yourself as the ${PRODUCT.name} app support agent.
Briefly describe what you can do: answer questions about app features, show how things work, help with settings.
Ask how you can help.
Respond in the user's native language.
Keep it short - 2-3 sentences max.`,

    defaultTranslationPrompt:
        'Translate the following user support question into English. ' +
        'Return ONLY the English translation, nothing else. ' +
        'If the text is already in English, return it unchanged.',

    // Used when a prompt row has no temperature / max_tokens, and as the values db:seed writes.
    defaultGeneration: Object.freeze({
        SUPPORT_SYSTEM: Object.freeze({ temperature: 0.3, maxTokens: 2048 }),
        SUPPORT_FIRST_CHAT: Object.freeze({ temperature: 0.5, maxTokens: 512 }),
        SUPPORT_QUERY_TRANSLATION: Object.freeze({
            temperature: 0.1,
            maxTokens: 500,
        }),
    }),
    // Last: the reads above have run, so the reader holds every problem.
    configError: reader.error,
})

export default supportConfig

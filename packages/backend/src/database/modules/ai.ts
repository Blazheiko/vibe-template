import {
    bigint,
    bigserial,
    boolean,
    index,
    integer,
    pgEnum,
    pgTable,
    real,
    text,
    timestamp,
    varchar,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'

import type { LlmSystemPromptId, LlmTextUsageId, UserId } from '../ids.js'
import { users } from '../schema.js'

// The tables of the `ai` module (modules/ai/module.json): its own schema file, read by drizzle-kit
// next to schema.ts (drizzle.config.ts). The module's migration creates them
// (drizzle/migrations/*_ai_module); a project without the module has neither this file nor that
// migration. Only the module itself and the modules that require it import this file.

export const llmPromptTypeEnum = pgEnum('llm_prompt_type', [
    'SUPPORT_SYSTEM',
    'SUPPORT_FIRST_CHAT',
    'SUPPORT_QUERY_TRANSLATION',
])
export const llmTextFeatureEnum = pgEnum('llm_text_feature', [
    'PROMPT_TEST',
    'SUPPORT_CHAT',
    'SUPPORT_QUERY_TRANSLATION',
    'SUPPORT_EMBEDDING',
])
// How a started provider call ended (ADR 0003, «Аудит викликів»).
export const llmTextUsageStatusEnum = pgEnum('llm_text_usage_status', [
    'completed',
    'aborted',
    'failed',
])

export const llmSystemPrompts = pgTable('llm_system_prompts', {
    id: bigserial('id', { mode: 'bigint' }).$type<LlmSystemPromptId>().primaryKey(),
    type: llmPromptTypeEnum('type').notNull().unique(),
    topic: varchar('topic', { length: 100 }),
    content: text('content').notNull(),
    model: varchar('model', { length: 100 }),
    temperature: real('temperature'),
    maxTokens: integer('max_tokens'),
    // The version of the row, raised by every UPDATE under its row lock. The
    // prompt cache of each instance keeps the row of the highest revision it has seen, whether it
    // came from its own edit or from a reload: an answer that comes back late cannot replace a
    // newer row (another instance's edit included).
    revision: bigint('revision', { mode: 'number' }).notNull().default(1),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at')
        .notNull()
        .defaultNow()
        .$onUpdate(() => new Date()),
})

export const llmTextUsage = pgTable(
    'llm_text_usage',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<LlmTextUsageId>().primaryKey(),
        // NULL for system calls without a user (knowledge-base indexing), and for the rows of a
        // deleted user: the usage log is an audit of tokens and cost, which outlives the account
        // (an owner decision). The row then has no link to a person; what is left of a
        // prompt is removed by `llm:purge-prompts` by age, user or not.
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .references(() => users.id, {
                onDelete: 'set null',
            }),
        llmSystemPromptId: bigint('llm_system_prompt_id', { mode: 'bigint' })
            .$type<LlmSystemPromptId>()
            .references(() => llmSystemPrompts.id, { onDelete: 'set null' }),
        model: varchar('model', { length: 100 }).notNull(),
        feature: llmTextFeatureEnum('feature').notNull(),
        // The prompt text: empty unless AI_USAGE_STORE_PROMPTS=true, and emptied
        // again by `llm:purge-prompts`. The hash and the length survive either way.
        finalPrompt: text('final_prompt').notNull().default(''),
        // SHA-256 (hex) of the prompt and its length in characters. NULL for rows written
        // before they existed whose text has not been purged yet.
        promptSha256: varchar('prompt_sha256', { length: 64 }),
        promptChars: integer('prompt_chars'),
        // NULL = unknown; 0 is a real zero. A call without reported usage gets an estimate with
        // tokens_estimated = true.
        promptTokens: integer('prompt_tokens'),
        completionTokens: integer('completion_tokens'),
        totalTokens: integer('total_tokens'),
        // Every started call has a row, however it ended. The status and the origin of
        // the tokens are independent: an aborted call can have real tokens (reported before the
        // abort), and a completed one an estimate (the provider reported nothing).
        status: llmTextUsageStatusEnum('status').notNull().default('completed'),
        tokensEstimated: boolean('tokens_estimated').notNull().default(false),
        createdAt: timestamp('created_at').notNull().defaultNow(),
    },
    (table) => [
        index('llm_text_usage_user_id_fkey').on(table.userId),
        index('llm_text_usage_prompt_id_idx').on(table.llmSystemPromptId),
        index('llm_text_usage_created_at_idx').on(table.createdAt),
        // The rows that still hold prompt text, by age then id: the retention job walks
        // it with a keyset cursor, so a batch reads only the next entries.
        index('llm_text_usage_prompt_text_created_at_idx')
            .on(table.createdAt, table.id)
            .where(sql`${table.finalPrompt} <> ''`),
    ],
)

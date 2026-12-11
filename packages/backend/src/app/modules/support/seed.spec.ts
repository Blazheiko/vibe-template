import { describe, expect, it } from 'vitest'

import supportConfig from '#config/support.js'
import { llmPromptTypeEnum, llmSystemPrompts } from '#database/modules/ai.js'
import type { ModuleSeedDb } from '../../../scripts/seed/module-seed.js'
import { supportModuleSeed } from './seed.js'
import { SEED_PROMPTS } from './seed-prompts.js'

describe('SEED_PROMPTS', () => {
    it('covers every llm_prompt_type exactly once', () => {
        expect(SEED_PROMPTS.map((p) => p.type).sort()).toEqual(
            [...llmPromptTypeEnum.enumValues].sort(),
        )
    })

    it('uses the runtime fallback texts and generation settings', () => {
        const byType = Object.fromEntries(SEED_PROMPTS.map((p) => [p.type, p]))
        expect(byType['SUPPORT_SYSTEM']?.content).toBe(supportConfig.defaultSystemPrompt)
        expect(byType['SUPPORT_SYSTEM']?.content).toContain('{context}')
        expect(byType['SUPPORT_FIRST_CHAT']?.content).toBe(supportConfig.defaultFirstChatPrompt)
        expect(byType['SUPPORT_QUERY_TRANSLATION']?.content).toBe(
            supportConfig.defaultTranslationPrompt,
        )
        for (const prompt of SEED_PROMPTS) {
            expect(prompt.temperature).toBe(
                supportConfig.defaultGeneration[prompt.type].temperature,
            )
            expect(prompt.maxTokens).toBe(supportConfig.defaultGeneration[prompt.type].maxTokens)
            expect(prompt.model).toBeNull()
        }
    })
})

// A database that keeps the prompt types and answers an insert the way
// `INSERT … ON CONFLICT (type) DO NOTHING RETURNING id` does; it records the conflict target.
function fakePromptDb(existing: readonly string[] = []): {
    db: ModuleSeedDb
    types: Set<string>
    targets: unknown[]
} {
    const types = new Set(existing)
    const targets: unknown[] = []
    const insert = (table: unknown) => {
        expect(table).toBe(llmSystemPrompts)
        return {
            values: (row: { type: string }) => ({
                onConflictDoNothing: (config: { target: unknown }) => {
                    targets.push(config.target)
                    return {
                        returning: () => {
                            if (types.has(row.type)) return Promise.resolve([])
                            types.add(row.type)
                            return Promise.resolve([{ id: BigInt(types.size) }])
                        },
                    }
                },
            }),
        }
    }
    return { db: { insert } as unknown as ModuleSeedDb, types, targets }
}

describe('supportModuleSeed', () => {
    it('inserts every missing prompt, one line per type, keyed by the type', async () => {
        const { db, types, targets } = fakePromptDb()
        const lines = await supportModuleSeed.run(db)

        expect(lines).toEqual(
            SEED_PROMPTS.map((p) => ({
                label: `prompt ${p.type}`,
                outcome: { status: 'inserted' },
            })),
        )
        expect([...types].sort()).toEqual([...llmPromptTypeEnum.enumValues].sort())
        expect(targets.every((target) => target === llmSystemPrompts.type)).toBe(true)
    })

    it('is idempotent: a second run only skips', async () => {
        const { db, types } = fakePromptDb()
        await supportModuleSeed.run(db)
        const second = await supportModuleSeed.run(db)

        expect(second.map((line) => line.outcome)).toEqual(
            SEED_PROMPTS.map(() => ({ status: 'skipped', reason: 'already_exists' })),
        )
        expect(types.size).toBe(SEED_PROMPTS.length)
    })

    it('skips a prompt that exists and inserts the rest', async () => {
        const { db } = fakePromptDb(['SUPPORT_SYSTEM'])
        const lines = await supportModuleSeed.run(db)

        expect(Object.fromEntries(lines.map((line) => [line.label, line.outcome.status]))).toEqual(
            Object.fromEntries(
                SEED_PROMPTS.map((p) => [
                    `prompt ${p.type}`,
                    p.type === 'SUPPORT_SYSTEM' ? 'skipped' : 'inserted',
                ]),
            ),
        )
    })
})

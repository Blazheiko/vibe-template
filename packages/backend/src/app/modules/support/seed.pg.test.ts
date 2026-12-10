import { afterAll, expect, it, vi } from 'vitest'

import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

// The `support` module seed on a real PostgreSQL: inserts the missing prompts once, then only skips
// (ON CONFLICT on the unique `type`), and never changes a prompt that exists. Runs in a transaction
// that is rolled back, so the prompts other suites keep are left as they were.
describeIf(hasPg)('support module seed on PostgreSQL', async () => {
    const { db, pool } = await import('#database/db.js')
    const { llmSystemPrompts } = await import('#database/modules/ai.js')
    const { eq } = await import('drizzle-orm')
    const { supportModuleSeed } = await import('./seed.js')
    const { SEED_PROMPTS } = await import('./seed-prompts.js')

    const rollback = new Error('rollback')

    afterAll(async () => {
        await pool.end()
    })

    it('inserts each prompt once, a second run inserts nothing and keeps an edited prompt', async () => {
        type Lines = Awaited<ReturnType<typeof supportModuleSeed.run>>
        let first: Lines = []
        let second: Lines = []
        let rows: { type: string; content: string }[] = []
        await expect(
            db.transaction(async (tx) => {
                await tx.delete(llmSystemPrompts)
                first = await supportModuleSeed.run(tx)
                await tx
                    .update(llmSystemPrompts)
                    .set({ content: 'edited' })
                    .where(eq(llmSystemPrompts.type, 'SUPPORT_SYSTEM'))
                second = await supportModuleSeed.run(tx)
                rows = await tx
                    .select({ type: llmSystemPrompts.type, content: llmSystemPrompts.content })
                    .from(llmSystemPrompts)
                throw rollback
            }),
        ).rejects.toBe(rollback)

        expect(first).toEqual(
            SEED_PROMPTS.map((p) => ({
                label: `prompt ${p.type}`,
                outcome: { status: 'inserted' },
            })),
        )
        expect(second).toEqual(
            SEED_PROMPTS.map((p) => ({
                label: `prompt ${p.type}`,
                outcome: { status: 'skipped', reason: 'already_exists' },
            })),
        )
        expect(rows).toHaveLength(SEED_PROMPTS.length)
        expect(rows.find((row) => row.type === 'SUPPORT_SYSTEM')?.content).toBe('edited')
    })
})

import type { ModuleSeed, ModuleSeedLine } from '../../../scripts/seed/module-seed.js'
import { llmSystemPrompts } from '#database/modules/ai.js'
import { SEED_PROMPTS } from './seed-prompts.js'

// The seed of the `support` module: the entry of the `seed` slot of scripts/seed/module-seeds.ts. The
// prompts are the support prompts (their texts are the fallbacks in config/support.ts); they are
// stored in the prompt table of `ai`, which `support` requires. Inserts each system prompt that is
// missing, by its type; an existing prompt (edited or not) is never changed, so a second run only
// skips.
export const supportModuleSeed: ModuleSeed = {
    module: 'support',
    async run(db): Promise<ModuleSeedLine[]> {
        const lines: ModuleSeedLine[] = []
        for (const prompt of SEED_PROMPTS) {
            const rows = await db
                .insert(llmSystemPrompts)
                .values(prompt)
                .onConflictDoNothing({ target: llmSystemPrompts.type })
                .returning({ id: llmSystemPrompts.id })
            lines.push({
                label: `prompt ${prompt.type}`,
                outcome:
                    rows.length > 0
                        ? { status: 'inserted' }
                        : { status: 'skipped', reason: 'already_exists' },
            })
        }
        return lines
    },
}

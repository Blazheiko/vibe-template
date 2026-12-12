import { eq, sql } from 'drizzle-orm'
import type { SupportArticleId } from '#app/shared/domain/ids.js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

// feat-025 (code-issues item 25): embedding writes use the schema objects and
// clearEmbedding is a single atomic statement.
describeIf(hasPg)('supportKnowledgeRepository embeddings on PostgreSQL', async () => {
    const { db, pool } = await import('#database/db.js')
    const { supportKnowledgeBase } = await import('#database/modules/support.js')
    const { supportKnowledgeRepository } = await import('./support-knowledge-repository.js')

    const unit = (index: number): number[] =>
        Array.from({ length: 1536 }, (_, i) => (i === index ? 1 : 0))
    const created: SupportArticleId[] = []

    const insertArticle = async (title: string, isActive = true): Promise<SupportArticleId> => {
        const [row] = await db
            .insert(supportKnowledgeBase)
            .values({ title, content: `${title} content`, isActive, updatedAt: new Date(0) })
            .returning({ id: supportKnowledgeBase.id })
        if (row === undefined) throw new Error('article not inserted')
        created.push(row.id)
        return row.id
    }

    const embeddingOf = async (id: SupportArticleId) => {
        const [row] = await db
            .select({
                hasEmbedding: sql<boolean>`${supportKnowledgeBase.embedding} IS NOT NULL`,
                updatedAt: supportKnowledgeBase.updatedAt,
            })
            .from(supportKnowledgeBase)
            .where(eq(supportKnowledgeBase.id, id))
        return row
    }

    let near = 0n as SupportArticleId
    let far = 0n as SupportArticleId
    let inactive = 0n as SupportArticleId

    beforeAll(async () => {
        near = await insertArticle('near')
        far = await insertArticle('far')
        inactive = await insertArticle('inactive', false)
        await supportKnowledgeRepository.setEmbedding(near, unit(0), 1)
        await supportKnowledgeRepository.setEmbedding(far, unit(1), 1)
        await supportKnowledgeRepository.setEmbedding(inactive, unit(0), 1)
    })

    afterAll(async () => {
        for (const id of created) {
            await db.delete(supportKnowledgeBase).where(eq(supportKnowledgeBase.id, id))
        }
        await pool.end()
    })

    it('setEmbedding stores the vector', async () => {
        expect((await embeddingOf(near))?.hasEmbedding).toBe(true)
    })

    it('searchByEmbedding orders active articles by distance', async () => {
        const result = await supportKnowledgeRepository.searchByEmbedding(unit(0), 5)
        const ours = result.filter((row) => created.includes(row.id))
        expect(ours.map((row) => row.id)).toEqual([near, far])
        expect(ours[0]?.distance).toBeCloseTo(0)
        expect(ours[1]?.distance).toBeCloseTo(1)
        expect(ours[0]).toMatchObject({ title: 'near', content: 'near content' })
    })

    it('searchByEmbedding drops articles farther than maxDistance (item 54)', async () => {
        const result = await supportKnowledgeRepository.searchByEmbedding(unit(0), 5, 0.5)
        const ours = result.filter((row) => created.includes(row.id))
        expect(ours.map((row) => row.id)).toEqual([near])
    })

    it('clearEmbedding drops the vector and bumps updatedAt in one statement', async () => {
        const spy = vi.spyOn(pool, 'query')
        try {
            await supportKnowledgeRepository.clearEmbedding(far)
            expect(spy).toHaveBeenCalledTimes(1)
        } finally {
            spy.mockRestore()
        }
        const row = await embeddingOf(far)
        expect(row?.hasEmbedding).toBe(false)
        expect(row?.updatedAt.getTime()).toBeGreaterThan(0)
    })

    // feat-160 (review 2026-11-10): the admin list pages with LIMIT/OFFSET. Without an ORDER BY
    // the pages follow the order the table happens to be read in, and an article edited between
    // two page requests moves: one article is shown twice and another never.
    describe('findAll pages in a stable order', () => {
        const category = `paging-${String(Date.now())}`
        const ids: SupportArticleId[] = []

        beforeAll(async () => {
            for (const title of ['first', 'second', 'third']) {
                const [row] = await db
                    .insert(supportKnowledgeBase)
                    .values({ title, content: `${title} content`, category })
                    .returning({ id: supportKnowledgeBase.id })
                if (row === undefined) throw new Error('article not inserted')
                ids.push(row.id)
                created.push(row.id)
            }
        })

        it('an article edited between two pages is neither repeated nor skipped', async () => {
            const firstPage = await supportKnowledgeRepository.findAll({
                category,
                limit: 2,
                offset: 0,
            })
            // The edit writes a new row version at the end of the table.
            await db
                .update(supportKnowledgeBase)
                .set({ title: 'first, edited' })
                .where(eq(supportKnowledgeBase.id, ids[0] ?? (0n as SupportArticleId)))
            const secondPage = await supportKnowledgeRepository.findAll({
                category,
                limit: 2,
                offset: 2,
            })

            expect(firstPage.rows.map((row) => row.id)).toEqual([ids[0], ids[1]])
            expect(secondPage.rows.map((row) => row.id)).toEqual([ids[2]])
            expect(secondPage.total).toBe(3)
        })

        it('orders the unfiltered list the same way', async () => {
            const { rows } = await supportKnowledgeRepository.findAll({ limit: 200 })
            const listed = rows.map((row) => row.id)
            expect(listed).toEqual([...listed].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)))
        })
    })
})

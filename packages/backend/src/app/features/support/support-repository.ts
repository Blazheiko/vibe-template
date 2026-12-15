import { db } from '#database/db.js'
import { supportChatHistory } from '#database/modules/support.js'
import { and, desc, eq, sql } from 'drizzle-orm'
import { keysetAfter } from '#app/shared/db/keyset-sql.js'
import type { InferSelectModel } from 'drizzle-orm'
import type { SupportMessageId, UserId } from '#app/shared/domain/ids.js'

export type SupportChatRow = InferSelectModel<typeof supportChatHistory>

export const supportRepository = {
    async addChatMessage(
        userId: UserId,
        role: 'user' | 'assistant',
        content: string,
        screenshots?: string[],
    ): Promise<SupportChatRow> {
        const [created] = await db
            .insert(supportChatHistory)
            .values({
                userId,
                role,
                content,
                screenshots:
                    screenshots !== undefined && screenshots.length > 0 ? screenshots : null,
            })
            .returning()
        if (created === undefined) {
            throw new Error('Failed to create support chat message')
        }
        return created
    },

    /**
     * Stores a user message once per client message id. A resend after a lost answer carries
     * the same id: the unique index (user, id) makes the second insert a no-op, even when it
     * races the first (it waits for the first transaction, then conflicts). `stored: false`
     * means the message was already there. Without an id every call stores a new row.
     */
    async addUserMessageOnce(
        userId: UserId,
        content: string,
        clientMessageId: string | undefined,
    ): Promise<{ stored: boolean; id: SupportMessageId | null }> {
        const inserted = await db
            .insert(supportChatHistory)
            .values({ userId, role: 'user', content, clientMessageId: clientMessageId ?? null })
            .onConflictDoNothing({
                target: [supportChatHistory.userId, supportChatHistory.clientMessageId],
            })
            .returning({ id: supportChatHistory.id })
        return { stored: inserted.length > 0, id: inserted[0]?.id ?? null }
    },

    /**
     * The messages for one page of the history, newest first (`id DESC`): the latest ones, or
     * those older than the id `after`. `limit + 1` rows: the caller cuts the page, and the extra
     * row tells that older messages exist. Ordered by id, not by `created_at`: rows inserted in
     * the same millisecond share a timestamp, an id is unique and increasing.
     */
    async findChatHistoryPage(
        userId: UserId,
        options: { after: SupportMessageId | null; limit: number },
    ): Promise<SupportChatRow[]> {
        const owner = eq(supportChatHistory.userId, userId)
        const where =
            options.after === null
                ? owner
                : and(owner, keysetAfter([supportChatHistory.id], [sql`${options.after}::bigint`]))
        return db
            .select()
            .from(supportChatHistory)
            .where(where)
            .orderBy(desc(supportChatHistory.id))
            .limit(options.limit + 1)
    },

    /** The last `limit` messages, oldest-first: the conversation the model is shown. */
    async findRecentForContext(userId: UserId, limit: number): Promise<SupportChatRow[]> {
        const rows = await db
            .select()
            .from(supportChatHistory)
            .where(eq(supportChatHistory.userId, userId))
            .orderBy(desc(supportChatHistory.id))
            .limit(limit)
        return rows.reverse()
    },

    async hasChatHistory(userId: UserId): Promise<boolean> {
        const [row] = await db
            .select({ id: supportChatHistory.id })
            .from(supportChatHistory)
            .where(eq(supportChatHistory.userId, userId))
            .limit(1)
        return row !== undefined
    },

    async deleteAllChatHistory(userId: UserId): Promise<number> {
        const deleted = await db
            .delete(supportChatHistory)
            .where(eq(supportChatHistory.userId, userId))
            .returning()
        return deleted.length
    },
}

import {
    AdminKnowledgeBaseListQuerySchema,
    EmptyFormInputSchema,
    SupportChatHistoryQuerySchema,
    SupportKnowledgeBaseCreateSchema,
    SupportKnowledgeBaseUpdateSchema,
} from 'shared/schemas'
import {
    SupportDeleteChatHistoryResponseSchema,
    SupportGetChatHistoryResponseSchema,
    SupportKnowledgeBaseDeleteResponseSchema,
    SupportKnowledgeBaseInitResponseSchema,
    SupportKnowledgeBaseItemResponseSchema,
    SupportKnowledgeBaseListResponseSchema,
    SupportKnowledgeBaseReindexResponseSchema,
    SupportScreenshotResponseSchema,
} from 'shared/responses'
import { knowledgeBaseContracts, supportContracts } from 'shared/contracts'

import type { HttpRouteList } from '#app/http/kernel.js'
import { authenticatedGroup, defineAuthenticatedRoute } from '#app/http/contract-route.js'
import {
    KB_ARTICLE_MAX_BODY_BYTES,
    KB_SCREENSHOT_MAX_FILE_BYTES,
    multipartBodyLimit,
} from '#app/shared/http/upload-limits.js'
import AdminKnowledgeBaseController from './admin-knowledge-base-controller.js'
import SupportController from './support-controller.js'

// The support chat history and the knowledge base: each route names its contract and its schemas
// here (docs/adr/0005-route-contracts.md, "Схеми біля маршруту"). The chat history is for the
// signed-in user; the knowledge base is administered under `admin` with one permission per group.
export const supportRoutes: HttpRouteList = [
    authenticatedGroup({
        group: [
            defineAuthenticatedRoute({
                contract: supportContracts.history,
                schemas: {
                    query: SupportChatHistoryQuerySchema,
                    response: SupportGetChatHistoryResponseSchema,
                },
                handler: SupportController.getChatHistory,
                description:
                    'Get a page of the support chat history (latest first page; `before` for older)',
            }),
            defineAuthenticatedRoute({
                contract: supportContracts.deleteHistory,
                schemas: { response: SupportDeleteChatHistoryResponseSchema },
                handler: SupportController.deleteChatHistory,
                description: 'Delete all support chat history',
            }),
            defineAuthenticatedRoute({
                contract: supportContracts.screenshot,
                schemas: { response: SupportScreenshotResponseSchema },
                handler: SupportController.getScreenshot,
                successStatus: 302,
                description: 'Get screenshot for a knowledge base article',
            }),
        ],
        description: 'Support routes',
        middlewares: ['session_web', 'csrf_guard'],
        prefix: 'support',
    }),
    authenticatedGroup({
        group: [
            defineAuthenticatedRoute({
                contract: knowledgeBaseContracts.list,
                schemas: {
                    query: AdminKnowledgeBaseListQuerySchema,
                    response: SupportKnowledgeBaseListResponseSchema,
                },
                handler: AdminKnowledgeBaseController.getAll,
                description: 'List all knowledge base articles',
            }),
            defineAuthenticatedRoute({
                contract: knowledgeBaseContracts.get,
                schemas: { response: SupportKnowledgeBaseItemResponseSchema },
                handler: AdminKnowledgeBaseController.getById,
                description: 'Get a knowledge base article by id',
            }),
            defineAuthenticatedRoute({
                contract: knowledgeBaseContracts.initStatus,
                schemas: { response: SupportKnowledgeBaseInitResponseSchema },
                handler: AdminKnowledgeBaseController.getInitStatus,
                description: 'Get knowledge base initialization status',
            }),
        ],
        description: 'Admin Knowledge Base: read',
        middlewares: ['session_web', 'csrf_guard'],
        permissions: ['kb.read'],
        prefix: 'admin',
    }),
    authenticatedGroup({
        group: [
            defineAuthenticatedRoute({
                contract: knowledgeBaseContracts.create,
                schemas: {
                    body: SupportKnowledgeBaseCreateSchema,
                    response: SupportKnowledgeBaseItemResponseSchema,
                },
                handler: AdminKnowledgeBaseController.create,
                successStatus: 201,
                maxBodySize: KB_ARTICLE_MAX_BODY_BYTES,
                description: 'Create a knowledge base article',
            }),
            defineAuthenticatedRoute({
                contract: knowledgeBaseContracts.update,
                schemas: {
                    body: SupportKnowledgeBaseUpdateSchema,
                    response: SupportKnowledgeBaseItemResponseSchema,
                },
                handler: AdminKnowledgeBaseController.update,
                maxBodySize: KB_ARTICLE_MAX_BODY_BYTES,
                description: 'Update a knowledge base article',
            }),
            defineAuthenticatedRoute({
                contract: knowledgeBaseContracts.remove,
                schemas: { response: SupportKnowledgeBaseDeleteResponseSchema },
                handler: AdminKnowledgeBaseController.delete,
                description: 'Delete a knowledge base article',
            }),
            defineAuthenticatedRoute({
                contract: knowledgeBaseContracts.uploadScreenshot,
                schemas: {
                    body: EmptyFormInputSchema,
                    response: SupportKnowledgeBaseItemResponseSchema,
                },
                handler: AdminKnowledgeBaseController.uploadScreenshot,
                maxBodySize: multipartBodyLimit(KB_SCREENSHOT_MAX_FILE_BYTES),
                // The group has no rate limit, and the body is read before the session and
                // permission checks.
                signedInBeforeBody: true,
                rateLimit: { windowMs: 60_000, maxRequests: 10 },
                description: 'Upload screenshot for a knowledge base article',
            }),
            defineAuthenticatedRoute({
                contract: knowledgeBaseContracts.removeScreenshot,
                schemas: { response: SupportKnowledgeBaseItemResponseSchema },
                handler: AdminKnowledgeBaseController.deleteScreenshot,
                description: 'Delete screenshot for a knowledge base article',
            }),
            defineAuthenticatedRoute({
                contract: knowledgeBaseContracts.reindex,
                schemas: {
                    body: EmptyFormInputSchema,
                    response: SupportKnowledgeBaseReindexResponseSchema,
                },
                handler: AdminKnowledgeBaseController.reindex,
                description: 'Reindex a knowledge base article',
            }),
        ],
        description: 'Admin Knowledge Base: edit articles',
        middlewares: ['session_web', 'csrf_guard'],
        permissions: ['kb.write'],
        prefix: 'admin',
    }),
    authenticatedGroup({
        group: [
            defineAuthenticatedRoute({
                contract: knowledgeBaseContracts.reindexAll,
                schemas: {
                    body: EmptyFormInputSchema,
                    response: SupportKnowledgeBaseReindexResponseSchema,
                },
                handler: AdminKnowledgeBaseController.reindexAll,
                description: 'Reindex all knowledge base articles',
            }),
            defineAuthenticatedRoute({
                contract: knowledgeBaseContracts.startInit,
                schemas: {
                    body: EmptyFormInputSchema,
                    response: SupportKnowledgeBaseInitResponseSchema,
                },
                handler: AdminKnowledgeBaseController.startInit,
                successStatus: 202,
                description: 'Initialize knowledge base from docs/support-knowledge-base',
            }),
        ],
        description: 'Admin Knowledge Base: bulk provider calls',
        middlewares: ['session_web', 'csrf_guard'],
        permissions: ['kb.manage'],
        prefix: 'admin',
    }),
]

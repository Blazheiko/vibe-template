# Ф4: інвентар файлів модулів `ai` і `support`

**Статус:** історична чернетка (feat-398, 2026-12-09). З feat-400 джерело правди — маніфести
`modules/ai/module.json`, `modules/support/module.json` і `modules/profiles.json` (перевіряє
`make verify-modules`; правила межі беруть з них файли й `requires`); опис — сторінка документації
`backend/modules.md`. Task list: [`template-simplification-f4-tasks.md`](./template-simplification-f4-tasks.md).
Нижче — інвентар на момент feat-398 з поправками feat-400 (позначено).

## Слоти

Якорі: `// @module-imports` (блок імпортів модуля) і `// @module-slot <назва>` (рядки реєстрації).
Модуль займає в кожному слоті один рядок або блок.

| Пакет    | Точка складання                            | Слоти                           | Вхід модуля                     |
| -------- | ------------------------------------------ | ------------------------------- | ------------------------------- |
| backend  | `src/app/routes/http-routes.ts`            | `routes`                        | `app/modules/<m>/routes.ts`     |
| backend  | `src/app/routes/ws-routes.ts`              | `ws-routes`                     | `app/modules/<m>/ws-routes.ts`  |
| backend  | `src/app/scheduler/jobs/index.ts`          | `jobs`                          | `app/modules/<m>/jobs.ts`       |
| backend  | `src/index.ts`                             | `startup`                       | `app/modules/<m>/startup.ts`    |
| backend  | `src/app/start/validate-runtime-config.ts` | `config`                        | `app/modules/<m>/config.ts`     |
| backend  | `src/scripts/seed/module-seeds.ts`         | `seed`                          | `app/modules/<m>/seed.ts`       |
| backend  | `src/app/repositories/index.ts`            | `repositories`                  | repository модуля (без імпорту) |
| frontend | `src/router/index.ts`                      | `router`, `admin-routes`        | `src/modules/<m>/index.ts`      |
| frontend | `src/components/menu/menu-items.ts`        | `menu-navigation`, `menu-legal` | `src/modules/<m>/index.ts`      |
| frontend | `src/views/admin/admin-pages.ts`           | `admin-pages`                   | `src/modules/<m>/index.ts`      |
| frontend | `src/composables/useSessionLifecycle.ts`   | `session-reset`                 | `src/modules/<m>/index.ts`      |

Відхилення від task list: на бекенді вхід модуля окремий для кожного слота, а не один `index.ts`
(`db:seed` не має завантажувати маршрути й Redis, `validateRuntimeConfig` — адаптери, а його spec з
`vi.resetModules()` — весь граф маршрутів); `index.ts` модуля — вхід для інших модулів (`support` →
`ai`). Слоти `config`, `repositories` і `session-reset` додано понад перелік task list: без них базовий
код імпортував би модуль поза точками складання.

Рядки модулів у слотах:

- **`ai`:** `routes` — `...aiModuleRoutes` (після `...supportModuleRoutes`, щоб порядок таблиці не
  змінився); `jobs` — `...aiModuleJobs` (друга позиція, як було); `startup` — `await aiModuleStartup()`;
  `config` — `aiModuleConfigCheck()`; `repositories` — блок
  `export { llmUsageRepository }` + `export type { LlmTextUsageRow, … }`.
- **`support`:** `routes` — `...supportModuleRoutes`; `ws-routes` — `...supportModuleWsRoutes`;
  `config` — `supportModuleConfigCheck()`; фронтенд: `router` — `...supportModuleRoutes`,
  `admin-routes` — `...supportModuleAdminRoutes`, `admin-pages` — `...supportModuleAdminPages`,
  `menu-navigation` / `menu-legal` — `...supportModuleNavigationItems` / `...supportModuleLegalItems`,
  `session-reset` — `useSupportModuleSessionReset()`; `seed` — `supportModuleSeed` (feat-400: сід промптів
  перенесено з `ai`).

## Модуль `ai`

`requires: []`.

**Backend, код** (`packages/backend/src/`):

- `app/modules/ai/` — `index.ts` (публічний вхід для `support`), `routes.ts`, `jobs.ts`, `startup.ts`,
  `config.ts` (сід промптів у feat-400 переїхав у `support`, див. нижче);
- `app/features/prompts/`, `app/features/llm-usage/`;
- `app/services/ai/` (адаптери OpenAI / xAI / Mistral, `ai-provider`, `ai-request-signal`, облік і
  бюджет у `usage/`);
- `app/repositories/ai/` (`llm-usage-repository.ts`);
- `app/scheduler/jobs/llm-prompt-retention.ts`;
- `config/ai.ts`;
- `scripts/purge-llm-prompts.ts`, `scripts/purge-llm-prompts-cli.ts`; script `llm:purge-prompts` у
  `packages/backend/package.json`.

**Backend, тести модуля:** усі `*.spec.ts` / `*.test.ts` у папках вище, а також
`app/scheduler/jobs/llm-prompt-retention.spec.ts`, `config/ai.spec.ts`,
`scripts/purge-llm-prompts-cli.redis.test.ts`.

**Вміст модуля в базових файлах** (розділити у feat-399 / feat-400):

- `database/schema.ts` — таблиці `llm_system_prompts`, `llm_text_usage`, enum `llm_prompt_type`
  (`SUPPORT_SYSTEM`, `SUPPORT_FIRST_CHAT`, `SUPPORT_QUERY_TRANSLATION`); `database/relations.ts`;
- `database/ids.ts` (реекспорт в `app/domain/ids.ts`) — `LlmSystemPromptId`, `LlmTextUsageId`;
- міграція модуля `packages/backend/src/drizzle/migrations/20261209155931_ai_module/` (feat-399: DDL модуля винесено з базових міграцій, ADR 0008);
- `shared`: `contracts/prompts.ts`, `responses/prompt-controller.ts`, `responses/llm-usage-controller.ts`,
  `schemas/main/prompt-test.ts`, `schemas/main/prompt-update.ts`, `schemas/query/usage.ts`, частини
  `contracts/admin.ts` (`textUsage`, `usageStats`), `contracts/index.ts`, `schemas/index.ts`,
  `responses/index.ts`, `access` (дозволи `ai_usage.read`, `prompts.manage`), `audit/audit-actions.ts`
  (`ai.prompt.updated`, ціль `llm_prompt`);
- базові тести, що згадують модуль: `app/scheduler/jobs/index.spec.ts` (перелік задач),
  `config/scheduler.spec.ts`, `scripts/run-job-args.spec.ts` (назва задачі),
  `app/start/validate-runtime-config.spec.ts` (`AI_*`), `app/routes/route-permissions.spec.ts`.

**Env** (`packages/backend/.env.optional.example`): `AI_TEXT_DRIVER`, `AI_REQUEST_TIMEOUT_MS`,
`AI_SUPPORT_DAILY_TOKEN_BUDGET`, `AI_SUPPORT_PROMPT_ALLOWANCE_TOKENS`, `AI_USAGE_STORE_PROMPTS`,
`AI_USAGE_PROMPT_RETENTION_DAYS`, `PROMPT_CACHE_TTL_MS`, `OPENAI_API_KEY`, `OPENAI_CHAT_MODEL`,
`OPENAI_CHAT_API_URL`, `OPENAI_EMBEDDING_MODEL`, `OPENAI_EMBEDDING_DIMENSIONS`, `XAI_API_KEY`,
`XAI_CHAT_MODEL`, `MISTRAL_API_KEY`, `MISTRAL_TEXT_MODEL`.

**Залежності пакетів** (`packages/backend/package.json`): `openai`, `@ai-sdk/xai`,
`@mistralai/mistralai`, `ai` (у коді їх імпортують лише `app/services/ai/`).

**Документація** (обидві локалі): `backend/ai.md`; розділи в `backend/database.md` (seed промптів, кеш
промптів), `backend/scheduler.md` (`llm-prompt-retention`), `backend/configuration.md` (`AI_*`),
`backend/request-lifecycle.md` (старт), `backend/caching-etag.md` (кеш промптів).

**Фронтенд:** окремих файлів немає (адмін-сторінок промптів і використання LLM у SPA немає; їх
використовує `api-playground` через `shared/contracts`).

**Рішення feat-400 (було відкритим питанням):** сід промптів брав тексти з `config/support.ts` (fallback
сервісів `support`, типи промптів — `SUPPORT_*`), тож він переїхав у `support`:
`app/modules/support/seed.ts`, `seed-prompts.ts`, `seed.spec.ts`, `seed.pg.test.ts`, рядок у слоті `seed`
— `supportModuleSeed`. Виняток правила межі `app/modules/ai/seed-prompts.ts -> config/support.ts`
прибрано; таблиця промптів лишається за `ai` (`support` її потребує через `requires`).

## Модуль `support`

`requires: ["ai"]` — з `ai` лише через `app/modules/ai/index.ts` (промпти, адаптери, облік і бюджет
токенів, `aiConfig`).

**Backend, код:** `app/modules/support/` (`routes.ts`, `ws-routes.ts`, `config.ts`, `seed.ts`, `seed-prompts.ts`),
`app/features/support/` (HTTP, WS, база знань, вбудовування, блокування in-flight), `config/support.ts`.

**Backend, тести модуля:** усі `*.spec.ts` / `*.test.ts` у `app/features/support/`, `config/support.spec.ts`,
`app/modules/support/seed.spec.ts`, `app/modules/support/seed.pg.test.ts`.

**Вміст модуля в базових файлах:**

- `database/schema.ts` — таблиці `support_knowledge_base`, `support_chat_history` (колонка
  `embedding vector(1536)`); `database/embedding-dimensions.ts`; `database/relations.ts`;
- `database/ids.ts` (реекспорт в `app/domain/ids.ts`) — `SupportArticleId`, `SupportMessageId`;
- `app/services/shared/upload-limits.ts` — `KB_ARTICLE_MAX_BODY_BYTES`, `KB_SCREENSHOT_MAX_FILE_BYTES`;
- `config/throttle-policies.ts` — політики чату підтримки (`supportChatUser`, …;
  `SUPPORT_CHAT_USER_RATE_LIMIT_*`, `SUPPORT_OPEN_CHAT_USER_RATE_LIMIT_*`);
- міграція модуля `packages/backend/src/drizzle/migrations/20261209155933_support_module/`; власний SQL
  `app/modules/support/pgvector.sql` (її перші оператори) і тести `app/modules/support/pgvector-sql.spec.ts`,
  `app/modules/support/pgvector-migration.pg.test.ts` (feat-399);
- образ PostgreSQL: `POSTGRES_IMAGE=pgvector/pgvector:pg16` у `packages/backend/.env.example` (його читають
  compose, prod-smoke і CI через `.github/workflows/postgres-image.yml`; feat-399);
- `shared`: `contracts/support.ts`, `contracts/knowledge-base.ts`, частини `contracts/ws.ts`
  (`supportWsContracts`), `responses/support-controller.ts`, `schemas/support/*`,
  `schemas/query/support.ts`, `access` (дозволи `kb.*`, роль `kb_editor`), `audit/audit-actions.ts` (`kb.*`, ціль `kb_article`), індекси;
- базові тести, що згадують модуль: `app/routes/entity-id-inputs.spec.ts`, `app/routes/ws-routes.spec.ts`,
  `app/routes/upload-limits.spec.ts`, `app/services/storage-object-replacement.pg.test.ts`,
  `app/features/admin/admin-audit-events-http.pg.test.ts`, `app/features/admin/admin-user-role-http.pg.test.ts`,
  `app/features/mfa/staff-passkey-mode-http.pg.test.ts`, `app/validate/ws-message-validator.spec.ts`,
  `vendor/start/upload-limits.transport.spec.ts`.

**Фронтенд** (`packages/frontend/src/`): `modules/support/index.ts`, `views/SupportView.vue`,
`views/admin/AdminKnowledgeBaseView.vue`, `components/admin/KnowledgeBaseArticleForm.vue`,
`composables/useSupportChat.ts`, `composables/useKnowledgeBaseInit.ts`, `stores/support.ts`,
`utils/support-send.ts`.

- Тести: `views/__tests__/SupportView.spec.ts`, `views/admin/__tests__/AdminKnowledgeBaseView.spec.ts`,
  `composables/__tests__/useSupportChat.spec.ts`, `stores/__tests__/support.spec.ts`,
  `utils/__tests__/support-send.spec.ts`, `utils/__tests__/api-core-support.spec.ts`; e2e
  `e2e/mock/support.spec.ts`, `e2e/mock/admin-knowledge-base.spec.ts`. (feat-400: `e2e/mock/support.ts` —
  спільний тестовий каркас e2e, його імпортують усі mock-специфікації; це база, не модуль.)
- Вміст модуля в базових файлах: `utils/api.ts` (`supportApi`, `adminKnowledgeBaseApi`, типи),
  локалі `locales/{en,uk,pl}.ts` (`menu.support`, тексти чату й бази знань), іконка `kb` у
  `views/admin/AdminLayout.vue`, базові тести з `/support` (`MenuButton.spec.ts`,
  `admin-pages.spec.ts`, `useSessionLifecycle.spec.ts`, e2e меню й адмін-таблиць).

**Env** (`.env.optional.example`): `SUPPORT_DEFAULT_LANGUAGE`, `SUPPORT_EMBEDDING_BATCH_SIZE`,
`SUPPORT_SEARCH_MAX_DISTANCE`, `SUPPORT_CHAT_USER_RATE_LIMIT_MAX`, `SUPPORT_CHAT_USER_RATE_LIMIT_WINDOW_MS`,
`SUPPORT_OPEN_CHAT_USER_RATE_LIMIT_MAX`, `SUPPORT_OPEN_CHAT_USER_RATE_LIMIT_WINDOW_MS`.

**Інфраструктура:** `postgres: pgvector` — `POSTGRES_IMAGE` з pgvector (feat-399).

**Документація** (обидві локалі): розділи про чат і базу знань у `backend/ai.md`, `backend/websocket.md`,
`backend/storage.md`, `backend/audit-log.md`, `reference/roles-capabilities.md`,
`reference/implemented-features.md`, `frontend/index.md`.

**Лендинг:** згадка pgvector у `packages/landing/src/content/{en,uk,pl}.ts` — поле `edits` маніфесту
`support` (feat-401).

**feat-401:** таблиці обох модулів переїхали з `database/schema.ts` у `database/modules/ai.ts` і
`database/modules/support.ts` (файли модулів), relations модульних таблиць прибрано з `relations.ts`.

**Рішення feat-400:** `components/AiDisclosureBanner.vue` у `App.vue` і сторінка `views/AiPolicy.vue`
(`/ai-policy`, пункт меню `menu.aiPolicy`) — юридичні тексти про AI, а єдина AI-функція, яку бачить
користувач, — чат підтримки; тож вони належать `support`. Перенесення потребує нового слота в `App.vue`
(шаблон Vue, якоря там немає) і поки не зроблене: маніфест `support` називає їх в `inBase`. Перенести —
окремою фічею після feat-401 (у feat-401 не зроблено: потрібні слоти в шаблонах Vue `App.vue` і
`DashboardView.vue`, де ще й картка підтримки); доти `base` показує банер, сторінку `/ai-policy` і
картку `/support` на дашборді (`/support` у `base` — сторінка 404).

**Рішення власника (2026-12-10, feat-404):** банер про AI і сторінка `/ai-policy` лишаються в `base`
свідомо — як опис потенційної можливості (`template:add ai support`); документація
`guide/new-project.md` (обидві локалі) має про це примітку. Переносити їх у `support` не треба;
відкритою лишається лише картка підтримки на дашборді.

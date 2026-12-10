# ADR 0008: одноразове переписування застосованих міграцій для модулів `ai` і `support`

- **Статус:** прийнято 2026-12-09; реалізація — feat-399.
- **Дата запису:** 2026-12-09.
- **Джерело:** план [`docs/plan/template-simplification-plan.md`](../plan/template-simplification-plan.md)
  (розділ «Ф4»), task list [`docs/plan/template-simplification-f4-tasks.md`](../plan/template-simplification-f4-tasks.md).

## Контекст

Ф4 робить `ai` і `support` модулями, які проєкт може не мати (профіль `base`) або додати пізніше
(`template:add`). Їхній DDL був розкиданий по ланцюжку міграцій: таблиці `llm_*`, `support_*` і enum
`chat_role` — в init-міграції `20261017193054_init`, решта змін — ще в 8 міграціях. Колонка
`embedding vector(1536)` вимагала pgvector, тож `db:create` і PG-setup тестів безумовно виконували
`CREATE EXTENSION vector`, і будь-яка БД шаблону мусила бути на образі з pgvector.

Правило AGENTS.md — «застосовані міграції не редагуються». Без винятку з нього модуль неможливо
відокремити: його таблиці лишились би в базовому ланцюжку.

## Рішення

1. **Одноразовий виняток з правила.** Продакшну немає (шаблон, без зворотної сумісності), тож
   ланцюжок переписано один раз; правило «застосовані міграції не редагуються» діє й далі для
   всіх наступних змін.
2. **Базові міграції не містять DDL модулів.** З init прибрано таблиці `llm_system_prompts`,
   `llm_text_usage`, `support_chat_history`, `support_knowledge_base`, enum `chat_role`,
   `llm_prompt_type`, `llm_text_feature`, їхні індекси й зовнішні ключі. Вісім міграцій, що
   змінювали лише таблиці модулів (`…_llm_usage_nullable`, `…_support_client_message_id`,
   `…_llm_usage_prompt_hash`, `…_llm_usage_set_null_support_history_index`,
   `…_kb_content_version`, `…_llm_usage_status`, `…_llm_usage_prompt_text_idx`,
   `…_llm_prompt_revision`), видалено; `prevIds` наступних snapshots перелінковано, а сутності
   модулів прибрано зі snapshot init. `…_user_role_staff_roles` не змінено: вона додає значення
   `support_operator` / `kb_editor` / `user_admin` до базового enum `user_role` (ролі — частина
   базової політики доступу), таблиць `llm_*` не торкається.
3. **По одній міграції на модуль у кінці ланцюжка**, згенеровані `drizzle-kit generate` з
   кінцевої схеми: `…_ai_module` (enum і таблиці `ai`), потім `…_support_module`. Колонки
   створюються в порядку `schema.ts`, а не в історичному.
4. **Власний SQL `support` — окремим файлом**
   [`app/modules/support/pgvector.sql`](../../packages/backend/src/app/modules/support/pgvector.sql):
   DO-блок, що розрізняє три випадки pgvector і зупиняє міграцію з підказкою (1 — на сервері
   немає розширення; 2 — роль не може його встановити), потім `CREATE EXTENSION IF NOT EXISTS
vector`. Файл дослівно відкриває міграцію `…_support_module` (перевіряє
   `pgvector-sql.spec.ts`); `template:add` (feat-402) вставлятиме той самий файл у згенеровану
   міграцію. Випадок 2 перевіряється спробою `CREATE EXTENSION` у підтранзакції: право вирішує
   сервер, тож це працює й на керованих БД, де адмін-роль не суперкористувач.
5. **`db:create` і PG-setup тестів розширень не створюють.** Розширення ставить міграція модуля,
   якому воно потрібне; `db:create` працює на звичайному PostgreSQL.
6. **Образ PostgreSQL — змінна `POSTGRES_IMAGE`** у `packages/backend/.env.example` (шаблон =
   профіль `full`, тож `pgvector/pgvector:pg16`). Її читають `docker-compose.yml` (без значення за
   замовчуванням), prod-smoke і CI (`.github/workflows/postgres-image.yml`).

## Що робити з локальними БД, які застосували старий ланцюжок

Журнал `drizzle.__drizzle_migrations` такої БД не збігається з новим ланцюжком: `db:migrate`
спробує застосувати `…_ai_module` і впаде на вже наявних таблицях. Дані шаблону — демонстраційні,
тож БД перестворюється. Спершу наявний `packages/backend/.env` (`env-init` його не перезаписує)
отримує змінну образу, інакше `make services-up` зупиниться на `POSTGRES_IMAGE`:

```bash
echo 'POSTGRES_IMAGE=pgvector/pgvector:pg16' >> packages/backend/.env
docker compose --env-file packages/backend/.env up -d postgres
docker compose --env-file packages/backend/.env exec postgres dropdb -U postgres --force vibe_template
make db-create db-migrate db-seed ARGS=--demo
```

(`vibe_template` — `PGSQL_DB_NAME` з `.env`.) Окремої команди `db:reset` немає: перехід
одноразовий.

Схема чистої БД після нового ланцюжка збігається зі схемою після старого (дамп `pg_dump
--schema-only`, включно з розширенням `vector` і тригером `audit_events_no_update`); відрізняється
лише порядок колонок у таблицях модулів.

## Розглянуті альтернативи

- **Лишити історію й додати міграції модуля поверх** (видалення таблиць у базі, створення в
  модулі). Відхилено: профіль `base` усе одно проходив би через `vector(1536)` в init і потребував
  pgvector.
- **Стиснути весь ланцюжок в одну базову міграцію.** Відкладено (крок «Стискання міграцій» плану):
  потребує окремого приймання схеми й PG-тесту аудиту, а для розділення модулів не обов'язкове.
- **Значення `POSTGRES_IMAGE` за замовчуванням у Compose.** Відхилено: це друге джерело образу;
  без змінної Compose зупиняється й називає її.

## Наслідки

- Після оновлення гілки наявний `packages/backend/.env` треба доповнити `POSTGRES_IMAGE` (Compose
  без неї не стартує), а локальну БД перестворити (видалити й `db-create db-migrate db-seed`).
- `make test-pg` потребує сервера з pgvector (`PG_TEST_URL`); випадок 1 перевіряється на сервері
  без нього (`PG_NO_VECTOR_TEST_URL`, у CI — сервіс `postgres:16`), без змінної цей suite
  пропускається.
- Перехід образу на тому самому томі (`postgres:16` → `pgvector/pgvector:pg16`) перевірено:
  дані на місці, `CREATE EXTENSION vector` проходить. Обидва образи мають бути на одній базі Debian
  (зараз — trixie); застарілий локальний образ pgvector на bookworm дає попередження про версію
  collation, тож перед переходом — `docker pull` обох.

## Доповнення 2026-12-10: модуль `oauth` (feat-406)

Другий зріз Ф4 робить модулем `oauth`; той самий одноразовий виняток з правила «застосовані міграції не
редагуються» (продакшну немає) застосовано до його таблиць.

- З базових міграцій прибрано DDL таблиць `oauth_accounts` і `oauth_link_verifications`:
  `…_init` (таблиця `oauth_accounts`, її індекс і зовнішній ключ), `…_auth_token_expires_at_idx` (індекс
  `oauth_link_verifications_expires_at_idx`), `…_oauth_link_verifications` (лишилося лише
  `ALTER TABLE password_reset_tokens ADD COLUMN target_email`; назва теки не змінюється). Міграцію
  `…_drop_oauth_tokens` (лише колонки `oauth_accounts`) видалено, `prevIds` наступного snapshot
  перелінковано. Сутності таблиць прибрано зі snapshots (`ddl` / `deltas` / `footprints`).
- Нова міграція модуля в кінці ланцюжка — `20261210105340_oauth_module`, згенерована `drizzle-kit
generate` з `database/modules/oauth.ts` (після `…_ai_module` і `…_support_module`).
- Схема чистої БД після нового ланцюжка збігається зі схемою до змін (`pg_dump --schema-only`,
  нормалізовано порядок рядків); migration drift чистий.
- Те, що OAuth робив у базовому auth (claim, способи входу, другий крок MFA, таблиця токенів у
  `auth-token-cleanup`), іде через порти `app/ports` (feat-405); без модуля база їх не має.

**Локальні БД**, які застосували ланцюжок до feat-406: журнал `drizzle.__drizzle_migrations` має
`…_drop_oauth_tokens`, якої вже немає, а `…_oauth_module` впаде на наявних таблицях. Як і для
feat-399, БД перестворюється (дані шаблону демонстраційні):

```bash
docker compose --env-file packages/backend/.env exec postgres dropdb -U postgres --force vibe_template
make db-create db-migrate db-seed ARGS=--demo
```

## Доповнення 2026-12-10: модуль `push` (feat-407)

Той самий одноразовий виняток застосовано до таблиць модуля `push`.

- З базових міграцій прибрано DDL enum `push_notification_status` і таблиць `push_subscriptions`,
  `push_notifications_log`: `…_init` (enum, обидві таблиці, їхні індекси й зовнішні ключі) і
  `…_notification_center` (`ALTER TABLE push_subscriptions DROP COLUMN notification_types`; решта
  міграції — таблиці центру сповіщень — лишилася). Сутності прибрано зі snapshots.
- Нова міграція модуля в кінці ланцюжка — `20261210121522_push_module` (після `…_oauth_module`),
  згенерована `drizzle-kit generate` з `database/modules/push.ts`; `push_subscriptions` створюється
  одразу без `notification_types`.
- Схема чистої БД після нового ланцюжка збігається зі схемою до змін (`pg_dump --schema-only`,
  нормалізовано порядок рядків, назви обмежень ті самі); migration drift чистий.
- Обмеження `notification_preferences_channel_check` (`'push', 'email'`) лишається базовим: канали
  — каталог `shared/notifications`, а не модуль.

**Локальні БД**, які застосували ланцюжок до feat-407, перестворюються так само, як вище
(`dropdb`, потім `make db-create db-migrate db-seed ARGS=--demo`).

## Доповнення 2026-12-10: стискання базових міграцій (feat-412)

Крок 5 плану Ф4 («Стискання міграцій») виконано в самому шаблоні, а не кроком `new-project`: продакшну
немає, тож той самий одноразовий виняток з правила «застосовані міграції не редагуються» застосовано
до всього базового ланцюжка.

- 13 базових міграцій (`20261017193054_init` … `20261122160803_mfa_reset_notification_kind`) замінено
  однією `20261017193054_init`. Її SQL і snapshot (тип `base`) згенеровано `drizzle-kit generate` з
  `database/schema.ts` без схем модулів; власний SQL поза snapshot — тригер і функція
  `audit_events_no_update` — дописано в кінець. Назва теки лишилась старою, щоб міграція йшла перед
  міграціями модулів (ланцюжок упорядковано за назвою теки).
- Id snapshot стиснутої міграції — id останнього базового snapshot (`ca8036ac-…`), тож `prevIds`
  міграцій модулів (`…_ai_module` і далі) не змінено: вони, як і раніше, — різниці від повної базової
  схеми. Міграції модулів не змінювались.
- Приймання: схема чистої БД після нового ланцюжка збігається зі схемою після старого — каталог
  `.github/scripts/schema-catalog.sql` (таблиці, колонки, індекси, обмеження, розширення, тригери;
  порядок колонок не порівнюється) і `pg_dump --schema-only` з нормалізованим порядком рядків, для
  `full` (шаблон) і для `base` (`new-project`); migration drift чистий; `make test-pg` (зокрема
  PG-тести журналу аудиту з тригером) зелений на стиснутому ланцюжку. Порядок колонок у таблицях,
  які змінювались кількома міграціями (`users`, `password_reset_tokens`), тепер — порядок `schema.ts`.

**Локальні БД**, які застосували ланцюжок до feat-412: журнал `drizzle.__drizzle_migrations` має
12 міграцій, яких уже немає, і хеш старої `…_init`. БД перестворюється, як після feat-399:

```bash
docker compose --env-file packages/backend/.env exec postgres dropdb -U postgres --force vibe_template
make db-create db-migrate db-seed ARGS=--demo
```

(`vibe_template` — `PGSQL_DB_NAME` з `.env`.) Керованих БД із застосованим ланцюжком немає (шаблон).

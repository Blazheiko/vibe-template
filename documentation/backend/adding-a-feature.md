---
sidebar:
    - group: first-day
      order: 70
      label: '7. Як додати фічу'
    - group: tutorials
      order: 10
      label: '7. Як додати фічу'
---

# Як додати фічу в бекенд

Цей туторіал додає новий ресурс **`notes`** (нотатки поточного користувача) з двома ендпоінтами, `GET /api/notes` і `POST /api/notes`, і проходить усі шари архітектури проєкту: shared-схеми → Drizzle-таблиця й міграція → repository → transformer → service → controller → контракт і маршрути → unit-тест на Vitest. Фіча живе у двох папках: бекенд-частина — в `app/features/notes/` (repository, transformer, service, controller, маршрути й тести поруч; [`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/layering.spec.ts) перевіряє порядок шарів усередині неї), а її контракт і схеми — в `shared/src/features/notes/`.

::: tip Швидкий шлях: генератор

```bash
pnpm gen:resource notes        # або: make gen-resource ARGS=notes
```

Одна команда пише весь ланцюжок для `notes`, і `make check` проходить на ньому як є:

- таблицю в `database/schema.ts`, id рядка `NoteId` у `database/ids.ts` і міграцію `<timestamp>_create_notes/` (через `drizzle-kit generate`, без бази даних);
- `app/features/notes/`: repository, transformer, service, controller, `routes.ts`, `index.ts`, специ transformer, service і маршрутів (межі `revision`) та тест repository на PostgreSQL;
- `shared/src/features/notes/`: `contract.ts` (клієнтський дескриптор) і `schemas.ts` (схеми запитів і відповідей);
- реєстрацію в `http-routes.ts` і заготовку документації обома мовами.

Він пише п'ять маршрутів: список, один запис, створення, зміну й видалення. Кроки нижче показують його код, скорочений до списку й створення, пояснюють кожен файл і після кожного кажуть, що зазвичай змінюють. Імена, `--singular`, `--remove` і що генератор відмовляється робити: [Генератор ресурсу](/backend/gen-resource). Щоб написати фічу руками, пройдіть ті самі кроки й створіть файли самі.
:::

::: info Перед читанням
Пройдіть вправу [Перший маршрут](/guide/first-endpoint): там ті самі шари (схема → service → controller → route) показано без бази даних. Цей туторіал додає до них таблицю, міграцію, repository, transformer і захист маршруту сесією.
:::

::: tip Скіл для агента
Claude Code може пройти ці кроки сам: у репозиторії є скіл [`backend-feature`](https://github.com/Blazheiko/vibe-template/blob/main/.claude/skills/backend-feature/SKILL.md) (`.claude/skills/backend-feature/`). Він запускає генератор, а потім допрацьовує результат. Джерело правди — ця сторінка: якщо скіл і туторіал розходяться, правильний туторіал. Агенти без підтримки скілів читають цю сторінку напряму.
:::

Загальну картину шарів описано в [Архітектурі](/backend/architecture), роутинг і middleware — у [Маршрутизації](/backend/routing) і [Middleware](/backend/middlewares), роботу з БД — у [Базі даних](/backend/database), а шлях запиту — у [Життєвому циклі запиту](/backend/request-lifecycle).

::: tip Перевірено на практиці
Код нижче — це вихід `pnpm gen:resource notes` без маршрутів get, update і delete. Написаний руками в чисту копію репозиторію, він пройшов `pnpm typecheck`, `pnpm --filter backend test` (разом із `note-service.spec.ts`, перевіркою шарів `layering.spec.ts` і перевіркою маршрутів `route-contracts.spec.ts`), `npx eslint` для змінених файлів і перевірку графа бандла фронтенду, а запити з кроку 10 виконано на запущеному сервері.
:::

## Що буде створено

| Крок | Файл                                                                | Дія         | Після `gen:resource`              |
| ---- | ------------------------------------------------------------------- | ----------- | --------------------------------- |
| 1, 2 | `packages/shared/src/features/notes/schemas.ts`                     | новий       | правите: поля й межі              |
| 3    | `packages/backend/src/database/schema.ts`                           | правка      | правите: колонки                  |
| 3    | `packages/backend/src/database/ids.ts`                              | правка      | як згенеровано                    |
| 3    | `packages/backend/src/drizzle/migrations/<timestamp>_create_notes/` | генерується | нова на кожну зміну               |
| 4    | `packages/backend/src/app/features/notes/note-repository.ts`        | новий       | як згенеровано, + ваші запити     |
| 5    | `packages/backend/src/app/features/notes/note-transformer.ts`       | новий       | правите: поля                     |
| 6    | `packages/backend/src/app/features/notes/note-service.ts`           | новий       | правите: правила                  |
| 7    | `packages/backend/src/app/features/notes/note-controller.ts`        | новий       | як згенеровано                    |
| 8    | `packages/shared/src/features/notes/contract.ts`                    | новий       | як згенеровано                    |
| 8    | `packages/backend/src/app/features/notes/routes.ts`                 | новий       | як згенеровано, + ліміти, дозволи |
| 8    | `packages/backend/src/app/http/http-routes.ts`                      | правка      | як згенеровано                    |
| 9    | `packages/backend/src/app/features/notes/note-service.spec.ts`      | новий       | правите: тести правил             |

12 файлів: 8 нових, 3 правки й згенерована міграція. `pnpm gen:resource notes` пише всі дванадцять (остання колонка каже, які з них ви потім правите руками), а поруч із ними — `note-transformer.spec.ts`, `note-repository.pg.test.ts`, `index.ts` (що можуть імпортувати інші фічі) і заготовку документації `documentation/backend/notes.md` з її `en/`-двійником.

**Руками після генератора** ви змінюєте ресурс, а не зв'язки: колонки (крок 3, далі міграція на зміну), схеми (кроки 1–2), transformer і його спец (крок 5), правила сервісу і його спец (кроки 6, 9) та заготовку документації. Запити repository, controller, контракт, `routes.ts` і реєстрація лишаються згенерованими, доки ви не додаєте чи не прибираєте маршрут.

Більше нічого не правиться: жодного index у `shared` (папку фічі в `shared/src/features/` імпортують за її шляхом, `shared/features/notes/contract` і `shared/features/notes/schemas`, через exports `./features/*/contract` і `./features/*/schemas` у [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)), жодного barrel repository чи transformer (це файли фічі) і жодного реєстру схем (схеми маршруту названо поруч із ним у `routes.ts`). Виклик із фронтенду (кінець кроку 8) — код інтерфейсу, і в лік він не входить: генератор фронтенд-коду теж не пише. Фічі, написані до цієї розкладки (`notifications`, `push-subscriptions`, …), тримають контракти в `shared/src/contracts/`, а схеми — в `shared/src/schemas/` і `shared/src/responses/`; нова фіча використовує `shared/src/features/<name>/`.

## Крок 1. Схема вхідних даних у `shared`

Схеми фічі лежать в одному файлі, `packages/shared/src/features/<name>/schemas.ts`: вхідні схеми (цей крок) і схеми відповідей (наступний). Вхідні payload-и описуються ArkType-схемами; ключ `"+": "reject"` забороняє зайві поля.

```ts
// packages/shared/src/features/notes/schemas.ts
import { type } from '@arktype/type'

import { EntityIdSchema } from '../../brands/ids.js'
import { IsoDateTimeSchema } from '../../brands/wire.js'
import { cursorPageSchema } from '../../responses/cursor-page.js'
import {
    CanonicalErrorResponseSchema,
    type WithCanonicalError,
} from '../../responses/error-response.js'
import { cursorPageQueryFields } from '../../schemas/query/common.js'
import type { QueryInputOf } from '../../schemas/query/types.js'

// The request and response schemas of the feature: the server validates with them (routes.ts),
// the browser imports only their types (contract.ts).

// The bounds are the columns of `notes`: title varchar(200), body text (bounded here).
export const CreateNoteInputSchema = type({
    title: '1 <= string <= 200',
    'body?': 'string <= 5000',
    '+': 'reject',
})
export type CreateNoteInput = typeof CreateNoteInputSchema.infer
```

Бекенд імпортує його як `shared/features/notes/schemas`; в index нічого не додається. Генератор пише ще `UpdateNoteInputSchema` для `PATCH`: `revision` обов'язкова (та, яку прочитав клієнт, див. [Оптимістичне блокування](/backend/gen-resource#оптимістичне-блокування)), решта полів необов'язкові, `body: null` очищує текст.

**Після `gen:resource`:** змінюйте поля та їхні межі разом із колонками кроку 3; `'+': 'reject'` лишайте.

## Крок 2. Схеми відповідей у `shared`

Відповіді будуються як `type.or(<успіх>, CanonicalErrorResponseSchema)`, див. [error-response.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/error-response.ts). `NoteSchema` перелічує кожне поле, яке отримує клієнт (allow-list); `Note` — тип, який повертає transformer. Сервер перевіряє кожну відповідь маршруту за її схемою в будь-якому середовищі: розбіжність дає `500`, а зайве поле — `500` поза production і вирізається в production (режим `log`) — див. [Перевірка відповідей](/backend/response-validation). Додайте в той самий файл:

```ts
/** One note as the client gets it: every field is listed (an allow-list). */
export const NoteSchema = type({
    id: EntityIdSchema,
    /** Starts at 1 and grows with every change; PATCH and DELETE send it back. */
    revision: '1 <= number.integer <= 2147483647',
    title: 'string',
    body: 'string | null',
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
})
export type Note = typeof NoteSchema.infer

/** The page of the list when the query names no `limit`, and the largest one. */
export const NOTE_PAGE_DEFAULT = 20
export const NOTE_PAGE_MAX = 100

// GET: a cursor page; `cursor` is the `nextCursor` of the previous page.
export const ListNotesQuerySchema = type({
    ...cursorPageQueryFields({ defaultLimit: NOTE_PAGE_DEFAULT, maxLimit: NOTE_PAGE_MAX }),
    '+': 'reject',
})
export type ListNotesQuery = typeof ListNotesQuerySchema.infer
export type ListNotesQueryInput = QueryInputOf<typeof ListNotesQuerySchema>

/** A cursor page of the notes of the user, newest first. */
export const GetNotesResponseSchema = cursorPageSchema(NoteSchema)
export type GetNotesResponse = WithCanonicalError<typeof GetNotesResponseSchema.infer>

/** One note: the answer of GET, POST and PATCH. */
export const NoteResponseSchema = type.or(
    { status: "'success'", item: NoteSchema },
    CanonicalErrorResponseSchema,
)
export type NoteResponse = WithCanonicalError<typeof NoteResponseSchema.infer>
```

Генератор пише ще `DeleteNoteResponseSchema` (`{ status, id }`) і `RemoveNoteQuerySchema` (`?revision=` для `DELETE`). `revision` є в кожному рядку, який отримує клієнт: він надсилає її назад зі зміною чи видаленням. Id — `EntityIdSchema` (на дроті це рядок), дати — `IsoDateTimeSchema`.

Список — курсорна сторінка ([Пагінація](/backend/repositories#pagination)): `ListNotesQuerySchema` приймає `cursor` (`nextCursor` попередньої сторінки) і `limit`, а `cursorPageSchema(NoteSchema)` відповідає `{ status, items, nextCursor }`; список із додатковими полями передає їх другим аргументом (`cursorPageSchema(NoteSchema, { total: 'number' })`).

Перезбирати пакет вручну не треба. Dev-сервер (`pnpm dev`) і Vitest читають `src/` через умову `shared-source` (див. `exports` у [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)), а `pnpm typecheck` і `pnpm lint` самі інкрементально збирають `dist/` (`tsc --build`), з якого читають типи.

**Після `gen:resource`:** нова колонка доходить до клієнта лише тоді, коли її додали сюди, у transformer (крок 5) і в його спец.

## Крок 3. Таблиця й міграція

Додайте таблицю в кінець [packages/backend/src/database/schema.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts). Усі потрібні хелпери (`pgTable`, `bigserial`, `bigint`, `varchar`, `text`, `timestamp`, `index`) там уже імпортовано, а `users` оголошено вище у файлі.

Id рядка — брендований тип ([ADR 0007](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0007-branded-types.md)). Оголосіть його один раз у [database/ids.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/ids.ts), після інших рядків `defineRowId`: `export const NoteId = defineRowId('NoteId')` і `export type NoteId = RowIdOf<typeof NoteId>`, та додайте `NoteId` до `import type { … } from './ids.js'` у `schema.ts`. Значення дає конструктори: `NoteId.parse(raw)` для id зі шляху чи query (`null`, якщо рядок не id), `NoteId.of(raw)` для id, який записав сам застосунок; [app/shared/domain/ids.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/domain/ids.ts) реекспортує їх, а `toEntityId` приймає будь-який бренд id рядка. `.$type<…>()` змінює лише тип TypeScript: міграція та сама. Тоді id нотатки й id користувача не переплутати, а зовнішній рядок стає `NoteId` лише через `NoteId.parse`. Приведення (`as NoteId`) поза `app/shared/domain` і `database/ids.ts` — помилка ESLint (`local/no-brand-cast`), так само як приведення до контейнера бренду (`as NoteId[]`, `as Promise<NoteId>`, `as Record<string, NoteId>`) чи до параметра типу, обмеженого ним (feat-271).

```ts
export const notes = pgTable(
    'notes',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<NoteId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        title: varchar('title', { length: 200 }).notNull(),
        body: text('body'),
        // Optimistic locking: every update adds one, and a write names the revision it read.
        revision: integer('revision').notNull().default(1),
        createdAt: timestamp('created_at').notNull().defaultNow(),
        updatedAt: timestamp('updated_at')
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [index('notes_user_id_id_idx').on(table.userId, table.id.desc())],
)
```

Індекс обслуговує запит списку: рядки одного користувача, найновіший id першим. `$onUpdate` ставить `updated_at` за кожного оновлення через Drizzle; `revision` починається з 1, і репозиторій додає одиницю за кожного оновлення.

::: warning Часовий пояс
Колонка `timestamp` без часового поясу: Drizzle пише й читає JS `Date` як UTC, а `now()` береться в часовому поясі сесії PostgreSQL. Тому всі з'єднання застосунку й `db:seed` відкриваються з `TimeZone=UTC` ([`pool-options.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/pool-options.ts)), і `created_at` не зсувається, навіть якщо сервер PostgreSQL налаштований на інший пояс. Прямий SQL-клієнт (psql тощо) бачить значення в UTC лише якщо сам встановить `SET TimeZone = 'UTC'`.
:::

Згенеруйте міграцію ([drizzle.config.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/drizzle.config.ts) пише їх у `src/drizzle/migrations` у форматі «папка на міграцію»):

```bash
pnpm --filter backend db:generate --name create_notes    # або: make db-generate ARGS="--name create_notes"
```

`drizzle-kit generate` порівнює схему з попередніми знімками і **не потребує запущеної БД**. Він завантажує `schema.ts`, а та імпортує `shared/dist`: у свіжому клоні, де `shared` ще не збирали (`make setup` збирає), команда зупиняється з `Package subpath './brand' is not defined by "exports"`; виконайте один раз `pnpm --filter shared build` і повторіть. Результат — `src/drizzle/migrations/<timestamp>_create_notes/migration.sql`:

```sql
CREATE TABLE "notes" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint NOT NULL,
	"title" varchar(200) NOT NULL,
	"body" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "notes_user_id_id_idx" ON "notes" ("user_id","id" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;
```

Щоб застосувати міграцію до живої БД, виконайте `pnpm --filter backend db:migrate` (потрібен PostgreSQL з налаштуваннями `PGSQL_*`). У цьому прикладі зв'язок іде лише через `userId`, тому [relations.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/relations.ts) не змінюємо.

**Після `gen:resource`:** таблицю, id і міграцію генератор уже написав. Змінюйте колонки в `schema.ts` і генеруйте міграцію на зміну (`make db-generate ARGS="--name <зміна>"`); доки фічу не злито, можна натомість виконати `pnpm gen:resource --remove notes`, згенерувати знову й поправити таблицю, поки нічого не застосовано. Застосовану міграцію ніколи не редагують.

## Крок 4. Repository

Repository — єдине місце, де виконуються запити Drizzle. Кожен запит називає власника: методи приймають брендовані id, і власник іде першим: `findForUser(userId, id)`, `update(userId, id, data)` (ADR 0007, Р11). Типи рядків — через `InferSelectModel` / `InferInsertModel`; інтерфейс `I...Repository` і об'єкт-реалізація. Файл, назва якого закінчується на `-repository.ts`, — шар repository фічі: правила шарів застосовуються до нього за назвою.

```ts
// packages/backend/src/app/features/notes/note-repository.ts
import { and, desc, eq, sql } from 'drizzle-orm'
import type { InferInsertModel, InferSelectModel } from 'drizzle-orm'

import { db } from '#database/db.js'
import { notes } from '#database/schema.js'
import type { DbExecutor } from '#database/transaction.js'
import type { NoteId, UserId } from '#app/shared/domain/ids.js'
import { keysetAfter } from '#app/shared/db/keyset-sql.js'

export type NoteRow = InferSelectModel<typeof notes>
export type NoteInsert = InferInsertModel<typeof notes>

// Every query names the owner: a row of another user is never read, changed or deleted.
export interface INoteRepository {
    create(data: NoteInsert, executor?: DbExecutor): Promise<NoteRow>
    /**
     * Rows of the user newest first, after the id `after` when given: `limit + 1` of them, so
     * the caller cuts the page and knows whether more follow.
     */
    listForUser(userId: UserId, page: { after: NoteId | null; limit: number }): Promise<NoteRow[]>
}

export const noteRepository: INoteRepository = {
    async create(data, executor = db) {
        const [created] = await executor.insert(notes).values(data).returning()
        if (created === undefined) throw new Error('Note was not inserted')
        return created
    },

    async listForUser(userId, page) {
        const owner = eq(notes.userId, userId)
        return await db
            .select()
            .from(notes)
            .where(
                page.after === null
                    ? owner
                    : and(owner, keysetAfter([notes.id], [sql`${page.after}::bigint`])),
            )
            .orderBy(desc(notes.id))
            .limit(page.limit + 1)
    },
}
```

`executor = db` дає сервісу змогу виконати запис у транзакції (`withTransactionResult`). Генератор пише ще `findForUser`, `update` і `delete`, кожен з `userId`; `update(userId, id, revision, data)` і `delete(userId, id, revision)` ще й називають `revision`, яку прочитав клієнт, і не зачіпають рядка, якщо вона змінилася, а `update` у тому самому `UPDATE` пересуває `revision` (`revision + 1`, на максимумі int4 — назад до `1`) ([Оптимістичне блокування](/backend/gen-resource#оптимістичне-блокування)), і `note-repository.pg.test.ts`, який запускає їх на PostgreSQL (`make test-pg`); власника нотаток він створює фабрикою `createFactories` ([Фабрики тестових даних](/backend/testing#фабрики-тестових-даних)), а не ручною вставкою в `users`.

Service і transformer фічі імпортують його відносним шляхом (`./note-repository.js`). Поза фічею його не імпортує ніхто: інша фіча дістається до `notes` лише через її `index.ts`, а `index.ts` не експортує repository ([`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/layering.spec.ts)).

**Після `gen:resource`:** додайте запити, потрібні ресурсу (фільтр, підрахунок для ліміту на користувача); `userId` лишайте в кожному.

## Крок 5. Transformer

Transformer перетворює рядок БД на публічний DTO: id → `EntityId` через `toEntityId` (на дроті це рядок), `Date` → `IsoDateTime` через `toIsoDateTime` з `shared/brand`. Внутрішні поля (`userId`) назовні не віддаються: transformer явно перелічує поля відповіді, тож нова колонка не потрапить в API, доки її не додали тут.

```ts
// packages/backend/src/app/features/notes/note-transformer.ts
import { toIsoDateTime } from 'shared/brand'
import type { Note } from 'shared/features/notes/schemas'

import { toEntityId } from '#app/shared/domain/ids.js'
import type { NoteRow } from './note-repository.js'

// The wire form of a row. Every field the client gets is named here: a new column of the table
// stays on the server until it is added below (and to NoteSchema in shared).
export const noteTransformer = {
    serialize(row: NoteRow): Note {
        return {
            id: toEntityId(row.id),
            revision: row.revision,
            title: row.title,
            body: row.body,
            createdAt: toIsoDateTime(row.createdAt),
            updatedAt: toIsoDateTime(row.updatedAt),
        }
    },

    serializeArray(rows: readonly NoteRow[]): Note[] {
        return rows.map((row) => noteTransformer.serialize(row))
    },
}
```

Transformer імпортує лише тип рядка з repository (`import type`): під час виконання він не імпортує ні repository, ні service. Генератор пише ще `note-transformer.spec.ts`: він показує, що власник і нова колонка лишаються на сервері.

**Після `gen:resource`:** називайте кожне нове поле тут і в специ.

## Крок 6. Service

Сервіс містить бізнес-логіку. Очікувані результати (не знайдено, конфлікт, ліміт) він повертає як `AppResult<T>` (`Result` з `better-result`, див. [errors.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/errors.ts)). Виклики repository не обгортаються: збій БД кидається, і транспорт відповідає 500 з логом і подією в Sentry ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)).

```ts
// packages/backend/src/app/features/notes/note-service.ts
import { Result } from 'better-result'
import type { CursorPage } from 'shared/responses'
import type { CreateNoteInput, Note } from 'shared/features/notes/schemas'

import { decodeCursor, encodeCursor, onePart, takePage } from '#vendor/utils/db/keyset.js'
import { NoteId, type UserId } from '#app/shared/domain/ids.js'
import { asCursor } from '#app/shared/domain/wire.js'
import { badRequest, type AppResult } from '#app/shared/errors/errors.js'
import { noteRepository } from './note-repository.js'
import { noteTransformer } from './note-transformer.js'

/** The cursor format of the list: its tag, then the id of the last row of the page. */
const NOTE_CURSOR_FORMAT = 'notes.v1'

// The notes of the signed-in user. Expected outcomes are results; a database failure
// throws and the route answers 500 (ADR 0004).
export const noteService = {
    /**
     * A cursor page of the user's rows, newest first. A cursor this list did not make is a 400
     * with reason `invalid_cursor`.
     */
    async list(
        userId: UserId,
        page: { cursor?: string | undefined; limit: number },
    ): Promise<AppResult<CursorPage<Note>>> {
        let after: NoteId | null = null
        if (page.cursor !== undefined) {
            after = decodeCursor(page.cursor, NOTE_CURSOR_FORMAT, onePart(NoteId.parse))
            if (after === null) return Result.err(badRequest('Invalid cursor', 'invalid_cursor'))
        }
        const rows = await noteRepository.listForUser(userId, { after, limit: page.limit })
        const cut = takePage(rows, page.limit, (row) => row.id)
        return Result.ok({
            items: noteTransformer.serializeArray(cut.items),
            nextCursor:
                cut.next === null
                    ? null
                    : asCursor(encodeCursor(NOTE_CURSOR_FORMAT, [String(cut.next)])),
        })
    },

    async create(userId: UserId, input: CreateNoteInput): Promise<AppResult<{ item: Note }>> {
        const row = await noteRepository.create({
            userId,
            title: input.title,
            body: input.body ?? null,
        })
        return Result.ok({ item: noteTransformer.serialize(row) })
    },
}
```

Згенеровані `get`, `update` і `remove` відповідають `Result.err(noteNotFound())` (404) на рядок іншого користувача, а `update` — `400` на тіло, яке не називає жодного поля. Коли `update` чи `remove` не зачепили жодного рядка, сервіс читає рядок користувача: він є, отже `revision` застаріла (`409` з `reason: "stale_revision"`, `noteStale()`), або його немає (`404`).

Список читає `limit + 1` рядків після позиції курсора й відрізає сторінку `takePage`: зайвий рядок лише каже, що є ще. Курсор, якого список не видавав (сміття, курсор іншого списку, старий формат), — `400 bad_request` з `reason: invalid_cursor`.

**Після `gen:resource`:** правила ресурсу — сюди (ліміт, конфлікт, обмеження кількості записів на користувача при створенні: генератор не ставить жодного), і тест на них — у спец.

## Крок 7. Controller

Контролер — тонкий шар. Його маршрути належать захищеній групі (наступний крок), тож кожен handler отримує id користувача, що увійшов, другим аргументом: ні `requireUserId`, ні гілки `unauthorized()`. Він бере вже провалідований payload через `getTypedPayload`, викликає сервіс і повертає його `AppResult`; маршрут перетворює його на відповідь через `fromResult` (значення стає тілом зі `status: 'success'`, помилка — канонічною помилкою з її HTTP-статусом). Усі поля `context` (`httpData`, `responseData`, `session`, `auth`, `logger`) описані в [HttpContext докладно](/backend/controllers#httpcontext-докладно).

```ts
// packages/backend/src/app/features/notes/note-controller.ts
import type {
    CreateNoteInput,
    GetNotesResponse,
    ListNotesQuery,
    NoteResponse,
} from 'shared/features/notes/schemas'

import type { HttpContext } from '#vendor/types/types.js'
import { getTypedPayload } from '#vendor/validation/get-typed-payload.js'
import type { SuccessValue } from '#app/http/contract-route.js'
import type { UserId } from '#app/shared/domain/ids.js'
import type { AppResult } from '#app/shared/errors/errors.js'
import { noteService } from './note-service.js'

// The notes of the signed-in user. The handlers belong to an authenticated group: each
// gets the user id and answers an AppResult the route turns into the body.

type Answer<TResponse> = Promise<AppResult<SuccessValue<TResponse>>>

export default {
    list: (
        context: HttpContext<unknown, ListNotesQuery>,
        userId: UserId,
    ): Answer<GetNotesResponse> => {
        const { cursor, limit } = context.httpData.query
        return noteService.list(userId, { cursor, limit })
    },

    create: (context: HttpContext<CreateNoteInput>, userId: UserId): Answer<NoteResponse> =>
        noteService.create(userId, getTypedPayload(context)),
}
```

Handlers — стрілкові властивості: маршрут передає їх як `handler: fromResult(NoteController.list)`, без `.bind`. Анотація `Answer<…>` прив'язує кожен handler до його типу відповіді: якщо `create` поверне не успішне тіло `NoteResponse`, `tsc` впаде тут. Згенеровані `get`, `update` і `remove` читають id зі шляху як `ParamsOf<Contracts['get']>` і розбирають його через `NoteId.parse`: рядок, який не є id, отримує ту саму відповідь, що й рядок іншого користувача.

Якщо дії нема чого повертати (наприклад, видалення), handler, **не** загорнутий у `fromResult`, повертає `null`: відповідь буде `204 No Content` без тіла, а явно заданий 201 чи 202 збережеться. `fromResult` завжди відповідає тілом, `{ ...value, status: 'success' }` (його значення має бути об'єктом), тож такий маршрут передає handler без нього, а помилку мапить сам (`respond` або `mapControllerError`). Деталі — [Відповідь без даних](/backend/request-lifecycle#відповідь-без-даних). Згенерований `remove` натомість відповідає `{ id }` через `fromResult`. Відповідь `204` OpenAPI не перелічує: операція такого маршруту показує `200`.

Якщо дія відповідає іншим статусом успіху (`201` для створення, `202` для прийнятої фонової роботи, `302` для редиректу), кроків два: handler ставить його сам (`context.responseData.status = 201`; для `302` ще й заголовок `Location`), а маршрут у кроці 8 оголошує той самий `successStatus: 201`. [`success-status.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/success-status.spec.ts) звіряє їх за таблицею маршрутів ([Маршрутизація → Документація](/backend/routing#документація)). `fromResult` статус, поставлений handler'ом, не змінює.

## Крок 8. Контракт і маршрути

Кожен HTTP-маршрут застосунку оголошено через контракт, зі схемами поруч ([ADR 0005](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0005-route-contracts.md), [Маршрутизація](/backend/routing#http-маршрути-defineroute)). Хелпер маршруту без контракту (`defineRawRoute`) у коді застосунку забороняє ESLint, а маршрут без контракту, без схем поруч чи без схеми відповіді не пройде тест [`route-contracts.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/route-contracts.spec.ts). Для нотаток потрібні три частини: контракт у `shared/src/features/notes/`, `routes.ts` фічі й один рядок у таблиці маршрутів.

**Контракт.** Він описує метод, повний шлях під API-префіксом і типи тіла, query й відповіді. Його імпортує браузер, тож схеми імпортуються лише як типи (`import type`): під час виконання контракт — це `{ method, path }`, і ArkType у бандл фронтенду не потрапляє ([`check-bundle-graph`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/scripts/check-bundle-graph.mjs) падає на імпорті значення з `schemas.ts`).

```ts
// packages/shared/src/features/notes/contract.ts
import { contract } from '../../contracts/core.js'
import type {
    CreateNoteInputSchema,
    GetNotesResponse,
    ListNotesQueryInput,
    NoteResponse,
} from './schemas.js'

// The client descriptor of the routes: the browser imports it, so the schemas are imported as
// types only (check-bundle-graph keeps ArkType out of the bundle).
export const noteContracts = {
    list: contract<undefined, ListNotesQueryInput, GetNotesResponse>()('get', '/notes'),
    create: contract<typeof CreateNoteInputSchema.inferIn, undefined, NoteResponse>()(
        'post',
        '/notes',
    ),
} as const
```

Його імпортують як `shared/features/notes/contract`, без index, який треба правити (перебудова `shared` не потрібна). `route-contracts.spec.ts` знаходить контракт кожної папки в `shared/src/features/` і перевіряє, що кожен його маршрут оголошено рівно один раз.

**Маршрути фічі.** Один виклик `defineRoute` зв'язує контракт з його runtime-схемами й handler; компілятор звіряє їх між собою саме там. Маршрути лише для користувача, що увійшов, оголошуються через `defineAuthenticatedRoute` всередині `authenticatedGroup`:

```ts
// packages/backend/src/app/features/notes/routes.ts
import { noteContracts as contracts } from 'shared/features/notes/contract'
import {
    CreateNoteInputSchema,
    GetNotesResponseSchema,
    ListNotesQuerySchema,
    NoteResponseSchema,
} from 'shared/features/notes/schemas'

import {
    authenticatedGroup,
    defineAuthenticatedRoute,
    fromResult,
} from '#app/http/contract-route.js'
import NoteController from './note-controller.js'

// The notes of the signed-in user: each route names its contract and its schemas here
// (docs/adr/0005-route-contracts.md, "Схеми біля маршруту").
export const noteRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: contracts.list,
            schemas: { query: ListNotesQuerySchema, response: GetNotesResponseSchema },
            handler: fromResult(NoteController.list),
            description: 'A cursor page of the notes of the current user, newest first',
        }),
        defineAuthenticatedRoute({
            contract: contracts.create,
            schemas: { body: CreateNoteInputSchema, response: NoteResponseSchema },
            handler: fromResult(NoteController.create),
            description: 'Create a note',
        }),
    ],
    description: 'Notes routes',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'notes',
})
```

**Таблиця маршрутів.** [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts) лише збирає маршрути фіч. Імпортуйте групу після інших імпортів `#app/features/…/routes.js` і додайте її останнім елементом масиву, перед `] satisfies HttpRouteList`:

```ts
import { noteRoutes } from '#app/features/notes/routes.js'
// ...
    noteRoutes,
] satisfies HttpRouteList
```

`http-routes.ts` — єдиний модуль поза фічею, якому можна імпортувати її `routes.ts` (`layering.spec.ts`).

`url`, `method`, `validator` і `ResponseSchema` у маршруті не пишуться: метод і шлях `defineRoute` бере з контракту, схеми — зі `schemas`. Шлях контракту `/notes` має починатися з префікса групи `notes`, інакше сервер не стартує. `schemas` звіряється з контрактом: якщо вхід `CreateNoteInputSchema` розійдеться з типом тіла контракту або `list` лишиться без схеми `response`, `pnpm typecheck` впаде на цьому рядку `schemas:`. Тип payload обробника — вихід схеми `body`, а його відповідь звіряється зі схемою `response`: якщо `create` поверне щось інше, `tsc` впаде на рядку `handler:`.

`authenticatedGroup` запускає `middlewares` групи (`session_web` + `csrf_guard`, той самий набір, що в групи `avatar`), далі `auth_guard`, і handler ніколи не викликається без користувача, що увійшов (`401`). Отже, `POST` вимагає сесії й CSRF-токена (деталі — у [Маршрутизації](/backend/routing) і [Middleware](/backend/middlewares)). Група, де є й анонімні маршрути, оголошує їх через `defineRoute`, а захищений загортає в `signedInRoute(defineAuthenticatedRoute(...))`.

**Адмінському маршруту** потрібен дозвіл: додайте його в `permissions` групи (`permissions: ['kb.write']`, перевіряється як `can:kb.write` після `auth_guard`) або в `middlewares` маршруту (`['can:kb.write']`; для WS — `ws_can:<дозвіл>`), новий дозвіл — у каталог `shared/src/access`. Маршрут і його дозвіл впишіть у незалежну таблицю `HTTP_ROUTE_PERMISSION` (WS: `WS_ROUTE_PERMISSION`) у [`route-permissions.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/route-permissions.spec.ts), інакше тест матриці впаде. Докладніше: [Як додати роль або дозвіл](/reference/roles-capabilities#як-додати-роль-або-дозвіл).

Імена middleware типізовані: маршрут і його група приймають лише імена HTTP-ядра (`HttpMiddlewareName`), тож описка, дозвіл поза каталогом чи ім'я `ws_can:` в HTTP-маршруті не пройдуть `tsc`. Так само `queryArrays`: лише ключі query контракту ([Маршрутизація](/backend/routing#доступ-і-обмеження)).

Згенерована фіча має ще три маршрути: `get` (`'get'`, `'/notes/:noteId'`), `update` (`'patch'`, тип тіла й схема `body`) і `remove` (`'delete'`, без тіла, бо `DELETE` тіло не читає: [Методи і тіло запиту](/backend/routing#методи-і-тіло-запиту); його `revision` — у запиті `?revision=`, `RemoveNoteQuerySchema`). Маршрут прибирають разом у контракті, `routes.ts`, контролері, сервісі та їхніх тестах (`route-contracts.spec.ts` перевіряє, що кожен контракт має рівно один маршрут).

**Після `gen:resource`:** для маршруту додайте `rateLimit` (у створення його немає), `maxBodySize` для тіла понад типові 100 КБ JSON або дозвіл; приберіть маршрути, яких ресурсу не треба.

**Виклик з фронтенду.** Фронтенд викликає маршрути лише через [`callApi`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/api-client.ts) (прямі `baseApi.http`/`baseApi.upload` поза `utils/api-client.ts` забороняє ESLint). Контракт він імпортує як значення, а схеми — лише як типи; неправильне тіло чи зайве поле — помилка компіляції у фронтенді. Це код інтерфейсу, він не входить у лік файлів фічі вище, і генератор його не пише:

```ts
// packages/frontend/src/endpoints/notes.ts
import type { CreateNoteInput } from 'shared/features/notes/schemas'
import { noteContracts } from 'shared/features/notes/contract'

export const noteApi = {
    // `cursor` is the `nextCursor` of the page before; absent for the first page.
    list: (cursor?: string) =>
        callApi(noteContracts.list, cursor === undefined ? {} : { query: { cursor } }),
    create: (body: CreateNoteInput) => callApi(noteContracts.create, { body }),
}
```

## Крок 9. Тест сервісу

Тести сервісів лежать поряд із кодом і мокають модуль repository своєї фічі через `vi.mock`. БД для них не потрібна.

```ts
// packages/backend/src/app/features/notes/note-service.spec.ts
import { Result } from 'better-result'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { NoteId } from '#app/shared/domain/ids.js'
import { uid } from '../../../test-support/ids.js'

const repository = {
    create: vi.fn(),
    listForUser: vi.fn(),
}
vi.mock('./note-repository.js', () => ({ noteRepository: repository }))

const load = async () => (await import('./note-service.js')).noteService

const USER = uid(7)
const ID = 5n as NoteId
const row = {
    id: ID,
    userId: USER,
    title: 'Title',
    body: null,
    revision: 1,
    createdAt: new Date('2026-10-25T10:00:00.000Z'),
    updatedAt: new Date('2026-10-25T10:00:00.000Z'),
}

afterEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
})

describe('noteService', () => {
    it('lists the rows of the user as the wire form, with no cursor on the last page', async () => {
        repository.listForUser.mockResolvedValue([row])
        const result = await (await load()).list(USER, { limit: 20 })

        expect(repository.listForUser).toHaveBeenCalledWith(USER, { after: null, limit: 20 })
        expect(Result.isOk(result) ? result.value : result).toMatchObject({
            items: [{ id: '5' }],
            nextCursor: null,
        })
    })

    it('creates a row of the user, an absent body stored as null', async () => {
        repository.create.mockResolvedValue(row)
        const result = await (await load()).create(USER, { title: 'Title' })

        expect(repository.create).toHaveBeenCalledWith({ userId: USER, title: 'Title', body: null })
        expect(Result.isOk(result) ? result.value.item.title : result).toBe('Title')
    })

    it('lets a database failure reject instead of answering a result', async () => {
        repository.listForUser.mockRejectedValue(new Error('connection lost'))
        await expect((await load()).list(USER, { limit: 20 })).rejects.toThrow('connection lost')
    })
})
```

Transformer тут не мокається, тож тест перевіряє реальну серіалізацію (`5n` → `"5"`). Спец може приводити до бренду (`5n as NoteId`): `local/no-brand-cast` на тестах не працює. Згенерований спец покриває ще «не знайдено», застарілу `revision` (`409`), порожнє оновлення й видалення; `note-repository.pg.test.ts` запускає на PostgreSQL гонку двох змін з одного читання.

## Крок 10. Перевірка

```bash
pnpm typecheck
pnpm --filter backend test
npx eslint packages/backend/src/app/features/notes packages/backend/src/app/http \
  packages/backend/src/database packages/shared/src/features/notes
```

`pnpm typecheck` сам збирає `shared`, а Vitest читає його вихідний код: ручна перебудова не потрібна. `make check` запускає все це й більше (форматування, lint, граф бандла, дрейф міграцій); згенерована фіча проходить його як є.

### Ручна перевірка: запити й відповіді

Застосуйте міграцію і запустіть проєкт:

```bash
pnpm --filter backend db:migrate
pnpm dev
```

Маршрути захищені сесією, тому спершу треба увійти. Як і в [першому сценарії](/guide/getting-started#те-саме-через-curl), cookie зберігаються в `cookies.txt`, а CSRF-токен береться з `GET /api/main/init`. Використайте demo-користувача з `SEED_USER_*`:

```bash
B=http://127.0.0.1:3000/api
O='origin: http://localhost:5173'   # curl не додає Origin сам, а сервер його вимагає
csrf() { curl -s -b cookies.txt -c cookies.txt $B/main/init | sed -E 's/.*"csrfToken":"([^"]+)".*/\1/'; }

# вхід
curl -s -o /dev/null -b cookies.txt -c cookies.txt -H "$O" -H 'content-type: application/json' \
  -H "x-csrf-token: $(csrf)" \
  -d '{"identifier":"user@example.com","password":"<user-password>"}' $B/auth/login

CSRF=$(csrf)   # після входу токен новий
```

**Створити нотатку:**

```bash
curl -s -b cookies.txt -H "$O" -H 'content-type: application/json' -H "x-csrf-token: $CSRF" \
  -d '{"title":"Купити молоко","body":"2 літри"}' $B/notes
```

```json
{
    "item": {
        "id": "1",
        "revision": 1,
        "title": "Купити молоко",
        "body": "2 літри",
        "createdAt": "2026-12-08T16:41:30.999Z",
        "updatedAt": "2026-12-08T16:41:30.999Z"
    },
    "status": "success"
}
```

Статус `200`. Дати — завжди UTC (`Z`): transformer віддає `toIsoDateTime(date)`, незалежно від часового поясу сервера. Без поля `body` нотатка теж створюється, і в відповіді буде `"body": null`.

**Отримати список** (найновіші першими):

```bash
curl -s -b cookies.txt $B/notes
```

```json
{
    "items": [
        {
            "id": "2",
            "revision": 1,
            "title": "Подзвонити",
            "body": null,
            "createdAt": "2026-12-08T16:41:31.020Z",
            "updatedAt": "2026-12-08T16:41:31.020Z"
        },
        {
            "id": "1",
            "revision": 1,
            "title": "Купити молоко",
            "body": "2 літри",
            "createdAt": "2026-12-08T16:41:30.999Z",
            "updatedAt": "2026-12-08T16:41:30.999Z"
        }
    ],
    "nextCursor": null,
    "status": "success"
}
```

**Помилкові запити.** Кожен рядок нижче перевірено на запущеному сервері:

| Запит                                | Статус | Відповідь (скорочено)                                                                                   | Хто зупинив                     |
| ------------------------------------ | ------ | ------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `GET /notes` без cookie              | `401`  | `{"status":"error","code":"unauthorized","message":"Session expired or not found",...}`                 | `auth_guard`                    |
| `POST` з `{"title":""}`              | `422`  | `"code":"validation_failed"`, `"messages":["title must be non-empty"]`                                  | схема `CreateNoteInputSchema`   |
| `POST` з `{"title":"x","done":true}` | `422`  | `"messages":["done must be removed"]`                                                                   | `'+': 'reject'` у схемі         |
| `POST` з `content-type: text/plain`  | `415`  | `"code":"unsupported_media_type"`, `"allowedKinds":["json"]`                                            | ядро: маршрут приймає лише JSON |
| `POST` без `x-csrf-token`            | `403`  | `{"status":"error","code":"csrf_invalid","message":"Invalid CSRF token","reason":"token_mismatch",...}` | `csrf_guard`                    |

`CSRF_ENFORCE` за замовчуванням `true`, тож такий запит отримує `403`. Запит без заголовка `Origin` теж отримує `403`, але з `reason: "origin_mismatch"`. Як влаштований захист — [CSRF простими словами](/guide/csrf), деталі — [CSRF](/backend/security#csrf).

Те саме можна перевірити без curl в [API Playground](/playground/): він показує маршрути `notes` разом зі схемою тіла.

Перед мержем пройдіть повний Definition of Done з [AGENTS.md](https://github.com/Blazheiko/vibe-template/blob/main/AGENTS.md): `pnpm typecheck`, `pnpm lint`, `pnpm test` і ручну перевірку вище.

## Типові помилки

- **Продакшн-збірка без збірки `shared`.** `pnpm --filter backend start` і Docker читають `shared/dist/`: `pnpm build` спершу збирає його. Dev-серверу, Vitest і `pnpm typecheck` ручна перебудова не потрібна.
- **Імпорт файлу іншої фічі напряму**, а не через її `index.ts`, або `routes.ts` фічі звідкись, крім `http-routes.ts`. На цьому впаде `layering.spec.ts`.
- **Мок іншого модуля, ніж імпортує сервіс.** Сервіс імпортує `./note-repository.js`; `vi.mock('./note-repository.js')` у його spec перехоплює саме цей модуль.
- **Повернення `bigint` або `Date` з контролера.** Завжди пропускайте рядки через transformer.
- **Імпорт значень із `schemas.ts` у фронтенді.** `import { CreateNoteInputSchema } from 'shared/features/notes/schemas'` тягне ArkType у браузерний бандл, і `check-bundle-graph` (частина `make check`) його називає. Фронтенд імпортує контракт як значення, а схеми — лише через `import type`.
- **Кидання винятків із сервісу.** Повертайте `Result.err(...)`, а HTTP-статус виставить `mapControllerError`.

## Фонова задача

Фіча, якій потрібна періодична робота (чистка, retention), отримує задачу за розкладом поверх методу сервісу: `defineJob` в `app/scheduler/jobs/`, реєстрація в `jobs/index.ts`, `ctx.checkpoint()` передається до кожного SQL-кроку. Задача мусить бути ідемпотентною і безпечною для одночасного запуску двох копій. Див. [Фонові задачі](/backend/scheduler#як-додати-задачу).

::: tip Наступний крок
[Свій проєкт на шаблоні](/guide/your-project): перейменування, інтерфейс і вибір інтеграцій для вашого продукту.
:::

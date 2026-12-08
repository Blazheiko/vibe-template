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

Цей туторіал крок за кроком додає новий ресурс **`notes`** (нотатки поточного користувача) з двома ендпоінтами, `GET /api/notes` і `POST /api/notes`, і проходить усі шари архітектури проєкту: shared-схеми → Drizzle-таблиця й міграція → repository → transformer → service → controller → контракт і маршрути → unit-тест на Vitest. Бекенд-частина фічі живе в одній папці, `app/features/notes/`: її repository, transformer, service, controller, маршрути й тести лежать поруч, а [`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/layering.spec.ts) перевіряє порядок шарів усередині неї.

::: info Перед читанням
Пройдіть вправу [Перший маршрут](/guide/first-endpoint): там ті самі шари (схема → service → controller → route) показано без бази даних. Цей туторіал додає до них таблицю, міграцію, repository, transformer і захист маршруту сесією.
:::

::: tip Скіл для агента
Claude Code може пройти ці кроки сам: у репозиторії є скіл [`backend-feature`](https://github.com/Blazheiko/vibe-template/blob/main/.claude/skills/backend-feature/SKILL.md) (`.claude/skills/backend-feature/`). Джерело правди — ця сторінка: якщо скіл і туторіал розходяться, правильний туторіал. Агенти без підтримки скілів читають цю сторінку напряму.
:::

Загальну картину шарів описано в [Архітектурі](/backend/architecture), роутинг і middleware — у [Маршрутизації](/backend/routing) і [Middleware](/backend/middlewares), роботу з БД — у [Базі даних](/backend/database), а шлях запиту — у [Життєвому циклі запиту](/backend/request-lifecycle).

::: tip Перевірено на практиці
Весь код нижче було реально додано в чисту копію репозиторію, після чого пройшли `pnpm typecheck`, повний `pnpm --filter backend test` (разом із новим `note-service.spec.ts`, перевіркою шарів `layering.spec.ts` і перевіркою маршрутів `route-contracts.spec.ts`) та `npx eslint` для змінених файлів, а запити з кроку 10 виконано на запущеному сервері. Як зразок узято наявні фічі в `app/features/` (push-підписки, сповіщення).
:::

## Що буде створено

| Шар               | Файл                                                             | Дія         |
| ----------------- | ---------------------------------------------------------------- | ----------- |
| Shared: вхід      | `packages/shared/src/schemas/note/create-note.ts`                | новий       |
| Shared: вхід      | `packages/shared/src/schemas/index.ts`                           | правка      |
| Shared: відповіді | `packages/shared/src/responses/note-controller.ts`               | новий       |
| Shared: відповіді | `packages/shared/src/responses/index.ts`                         | правка      |
| Таблиця           | `packages/backend/src/database/schema.ts`                        | правка      |
| Id рядка          | `packages/backend/src/database/ids.ts`                           | правка      |
| Міграція          | `packages/backend/src/drizzle/migrations/<timestamp>_add_notes/` | генерується |
| Repository        | `packages/backend/src/app/features/notes/note-repository.ts`     | новий       |
| Transformer       | `packages/backend/src/app/features/notes/note-transformer.ts`    | новий       |
| Service           | `packages/backend/src/app/features/notes/note-service.ts`        | новий       |
| Controller        | `packages/backend/src/app/features/notes/note-controller.ts`     | новий       |
| Shared: контракт  | `packages/shared/src/contracts/notes.ts`                         | новий       |
| Shared: контракт  | `packages/shared/src/contracts/index.ts`                         | правка      |
| Маршрути          | `packages/backend/src/app/features/notes/routes.ts`              | новий       |
| Таблиця маршрутів | `packages/backend/src/app/routes/http-routes.ts`                 | правка      |
| Виклик фронтенду  | `packages/frontend/src/utils/api.ts`                             | правка      |
| Тест              | `packages/backend/src/app/features/notes/note-service.spec.ts`   | новий       |

17 файлів: 9 нових, 7 правок і згенерована міграція. Barrel для repository чи transformer правити не треба (це файли фічі, а не `app/repositories` і `app/transformers`), реєстру схем немає: схеми маршруту названо поруч із ним у `routes.ts`.

## Крок 1. Схема вхідних даних у `shared`

Вхідні payload-и описуються ArkType-схемами в `packages/shared/src/schemas/<домен>/`. Ключ `"+": "reject"` забороняє зайві поля, так само як у [create-subscription.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/push-subscription/create-subscription.ts).

```ts
// packages/shared/src/schemas/note/create-note.ts
import { type } from '@arktype/type'

export const CreateNoteInputSchema = type({
    title: '1 <= string <= 200',
    'body?': 'string <= 5000',
    '+': 'reject',
})

export type CreateNoteInput = typeof CreateNoteInputSchema.infer
```

Експортуйте схему й тип з [packages/shared/src/schemas/index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/index.ts) (звідти їх імпортують як `shared/schemas`):

```ts
export { CreateNoteInputSchema, type CreateNoteInput } from './note/create-note.js'
```

## Крок 2. Схеми відповідей у `shared`

Відповіді контролерів живуть у `packages/shared/src/responses/` і будуються як `type.or(<успіх>, CanonicalErrorResponseSchema)`, див. [push-subscription-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/push-subscription-controller.ts) та [error-response.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/error-response.ts). Тип `Note` — це публічний контракт, який повертає transformer. Сервер перевіряє кожну відповідь маршруту за цією схемою в будь-якому середовищі: розбіжність дає `500`, а зайве поле — `500` поза production і вирізається в production (режим `log`) — див. [Перевірка відповідей](/backend/response-validation).

```ts
// packages/shared/src/responses/note-controller.ts
import { type } from '@arktype/type'
import { EntityIdSchema } from '../brands/ids.js'
import { CanonicalErrorResponseSchema } from './error-response.js'

export const NoteSchema = type({
    id: EntityIdSchema,
    title: 'string',
    body: 'string | null',
    created_at: 'string | null',
})
export type Note = typeof NoteSchema.infer

export const GetNotesResponseSchema = type.or(
    { status: "'success'", notes: NoteSchema.array() },
    CanonicalErrorResponseSchema,
)
export type GetNotesResponse = typeof GetNotesResponseSchema.infer

export const CreateNoteResponseSchema = type.or(
    { status: "'success'", note: NoteSchema },
    CanonicalErrorResponseSchema,
)
export type CreateNoteResponse = typeof CreateNoteResponseSchema.infer
```

Додайте рядок у [packages/shared/src/responses/index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/index.ts):

```ts
export * from './note-controller.js'
```

Перезбирати пакет вручну не треба. Dev-сервер (`pnpm dev`) і Vitest читають `src/` через умову `shared-source` (див. `exports` у [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)), а `pnpm typecheck` і `pnpm lint` самі інкрементально збирають `dist/` (`tsc --build`), з якого читають типи.

## Крок 3. Таблиця й міграція

Додайте таблицю в кінець [packages/backend/src/database/schema.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts). Усі потрібні хелпери (`pgTable`, `bigserial`, `bigint`, `varchar`, `text`, `timestamp`, `index`) там уже імпортовано, а `users` оголошено вище у файлі.

Id рядка — брендований тип ([ADR 0007](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0007-branded-types.md)). Оголосіть його один раз у [database/ids.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/ids.ts): `export const NoteId = defineRowId('NoteId')` і `export type NoteId = RowIdOf<typeof NoteId>`, та додайте `NoteId` до `import type` у `schema.ts`. Значення дає конструктори: `NoteId.parse(raw)` для id зі шляху чи query (`null`, якщо рядок не id), `NoteId.of(raw)` для id, який записав сам застосунок; [app/domain/ids.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/domain/ids.ts) реекспортує їх, а `toEntityId` приймає будь-який бренд id рядка. `.$type<…>()` змінює лише тип TypeScript: міграція та сама. Тоді id нотатки й id користувача не переплутати, а зовнішній рядок стає `NoteId` лише через `NoteId.parse`. Приведення (`as NoteId`) поза `app/domain` і `database/ids.ts` — помилка ESLint (`local/no-brand-cast`), так само як приведення до контейнера бренду (`as NoteId[]`, `as Promise<NoteId>`, `as Record<string, NoteId>`) чи до параметра типу, обмеженого ним (feat-271).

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
        createdAt: timestamp('created_at').notNull().defaultNow(),
    },
    (table) => [index('notes_user_id_idx').on(table.userId)],
)
```

::: warning Часовий пояс
Колонка `timestamp` без часового поясу: Drizzle пише й читає JS `Date` як UTC, а `now()` береться в часовому поясі сесії PostgreSQL. Тому всі з'єднання застосунку й `db:seed` відкриваються з `TimeZone=UTC` ([`pool-options.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/pool-options.ts)), і `created_at` не зсувається, навіть якщо сервер PostgreSQL налаштований на інший пояс. Прямий SQL-клієнт (psql тощо) бачить значення в UTC лише якщо сам встановить `SET TimeZone = 'UTC'`.
:::

Згенеруйте міграцію ([drizzle.config.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/drizzle.config.ts) пише їх у `src/drizzle/migrations` у форматі «тека на міграцію»):

```bash
pnpm --filter backend db:generate --name add_notes
```

`drizzle-kit generate` порівнює схему з попередніми знімками й **не потребує запущеної БД**. Результат — `src/drizzle/migrations/<timestamp>_add_notes/migration.sql`:

```sql
CREATE TABLE "notes" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint NOT NULL,
	"title" varchar(200) NOT NULL,
	"body" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "notes_user_id_idx" ON "notes" ("user_id");--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;
```

Щоб застосувати міграцію до живої БД, виконайте `pnpm --filter backend db:migrate` (потрібен PostgreSQL з налаштуваннями `PGSQL_*`). У цьому прикладі зв'язок іде лише через `userId`, тому [relations.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/relations.ts) не змінюємо.

## Крок 4. Repository

Repository — єдине місце, де виконуються запити Drizzle. Його методи приймають брендовані id, і власник іде першим: `findForUser(userId, id)`, `update(userId, id, data)` (ADR 0007, Р11). Патерн узято з [push-subscription-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-repository.ts): типи рядків через `InferSelectModel` / `InferInsertModel`, інтерфейс `I...Repository` і об'єкт-реалізація. Файл, назва якого закінчується на `-repository.ts`, — шар repository фічі: правила шарів застосовуються до нього за назвою.

```ts
// packages/backend/src/app/features/notes/note-repository.ts
import { desc, eq } from 'drizzle-orm'
import type { InferInsertModel, InferSelectModel } from 'drizzle-orm'

import { db } from '#database/db.js'
import { notes } from '#database/schema.js'
import type { UserId } from '#app/domain/ids.js'

export type NoteRow = InferSelectModel<typeof notes>
export type NoteInsert = InferInsertModel<typeof notes>

export interface INoteRepository {
    create(data: NoteInsert): Promise<NoteRow>
    findByUserId(userId: UserId): Promise<NoteRow[]>
}

export const noteRepository: INoteRepository = {
    async create(data) {
        const [created] = await db.insert(notes).values(data).returning()
        if (created === undefined) {
            throw new Error('Failed to create note')
        }
        return created
    },

    async findByUserId(userId) {
        return await db
            .select()
            .from(notes)
            .where(eq(notes.userId, userId))
            .orderBy(desc(notes.createdAt))
    },
}
```

Service і transformer фічі імпортують його відносним шляхом (`./note-repository.js`). Поза фічею його не імпортує ніхто: інша фіча дістається до `notes` лише через її `index.ts` (якщо він колись знадобиться), а `index.ts` не експортує repository ([`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/layering.spec.ts)).

## Крок 5. Transformer

Transformer перетворює рядок БД на публічний DTO: id → `EntityId` через `toEntityId` (на дроті це рядок; схема відповіді оголошує `EntityIdSchema`), `Date` → ISO-рядок UTC через `toISOString()` (поле, яке схема оголошує `IsoDateTimeSchema`, отримує `toIsoDateTime(date)` з `shared/brand`), як у [push-subscription-transformer.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-transformer.ts). Внутрішні поля (`userId`) назовні не віддаються: transformer явно перелічує поля відповіді, тож нова колонка не потрапить в API, доки її не додали тут.

```ts
// packages/backend/src/app/features/notes/note-transformer.ts
import type { Note } from 'shared/responses'

import { toEntityId } from '#app/domain/ids.js'
import type { NoteRow } from './note-repository.js'

export const noteTransformer = {
    serialize(note: NoteRow): Note {
        return {
            id: toEntityId(note.id),
            title: note.title,
            body: note.body,
            created_at: note.createdAt.toISOString(),
        }
    },

    serializeArray(notes: NoteRow[]): Note[] {
        return notes.map((n) => noteTransformer.serialize(n))
    },
}
```

Transformer імпортує лише тип рядка з repository (`import type`): під час виконання він не імпортує ні repository, ні service.

## Крок 6. Service

Сервіс містить бізнес-логіку. Очікувані результати (не знайдено, конфлікт, ліміт) він повертає як `AppResult<T>` (`Result` з `better-result`, див. [errors.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/services/shared/errors.ts)). Виклики repository не обгортаються: збій БД кидається, і транспорт відповідає 500 з логом і подією в Sentry ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)).

```ts
// packages/backend/src/app/features/notes/note-service.ts
import { Result } from 'better-result'
import type { CreateNoteInput } from 'shared/schemas'
import type { Note } from 'shared/responses'

import type { UserId } from '#app/domain/ids.js'
import type { AppResult } from '#app/services/shared/errors.js'
import { noteRepository } from './note-repository.js'
import { noteTransformer } from './note-transformer.js'

export const noteService = {
    async getNotes(userId: UserId): Promise<AppResult<{ notes: Note[] }>> {
        const rows = await noteRepository.findByUserId(userId)
        return Result.ok({ notes: noteTransformer.serializeArray(rows) })
    },

    async createNote(userId: UserId, payload: CreateNoteInput): Promise<AppResult<{ note: Note }>> {
        const created = await noteRepository.create({
            userId,
            title: payload.title,
            body: payload.body ?? null,
        })
        return Result.ok({ note: noteTransformer.serialize(created) })
    },
}
```

## Крок 7. Controller

Контролер — тонкий шар. Його маршрути належать захищеній групі (наступний крок), тож кожен handler отримує id користувача, що увійшов, другим аргументом: ні `requireUserId`, ні гілки `unauthorized()`. Він бере вже провалідований payload через `getTypedPayload`, викликає сервіс і повертає його `AppResult`; маршрут перетворює його на відповідь через `fromResult` (значення стає тілом зі `status: 'success'`, помилка — канонічною помилкою з її HTTP-статусом). Усі поля `context` (`httpData`, `responseData`, `session`, `auth`, `logger`) описані в [HttpContext докладно](/backend/controllers#httpcontext-докладно). Структуру взято з [notification-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/notifications/notification-controller.ts).

```ts
// packages/backend/src/app/features/notes/note-controller.ts
import type { CreateNoteInput } from 'shared/schemas'
import type { CreateNoteResponse, GetNotesResponse } from 'shared/responses'

import type { HttpContext } from '#vendor/types/types.js'
import { getTypedPayload } from '#vendor/utils/validation/get-typed-payload.js'
import type { UserId } from '#app/domain/ids.js'
import type { SuccessValue } from '#app/routing/contract-route.js'
import type { AppResult } from '#app/services/shared/errors.js'
import { noteService } from './note-service.js'

/** What a handler answers: the success body of the response, without `status`, or an error. */
type Answer<TResponse> = Promise<AppResult<SuccessValue<TResponse>>>

export default {
    getNotes: (_context: HttpContext, userId: UserId): Answer<GetNotesResponse> =>
        noteService.getNotes(userId),

    createNote: (
        context: HttpContext<CreateNoteInput>,
        userId: UserId,
    ): Answer<CreateNoteResponse> => noteService.createNote(userId, getTypedPayload(context)),
}
```

Handlers — стрілкові властивості: маршрут передає їх як `handler: fromResult(NoteController.getNotes)`, без `.bind`. Анотація `Answer<…>` прив'язує кожен handler до його типу відповіді: якщо `createNote` поверне не успішне тіло `CreateNoteResponse`, `tsc` впаде тут.

Якщо дії нема чого повертати (наприклад, видалення), handler, **не** загорнутий у `fromResult`, повертає `null`: відповідь буде `204 No Content` без тіла, а явно заданий 201 чи 202 збережеться. `fromResult` завжди відповідає тілом, `{ ...value, status: 'success' }` (його значення має бути об'єктом), тож такий маршрут передає handler без нього, а помилку мапить сам (`respond` або `mapControllerError`). Деталі — [Відповідь без даних](/backend/request-lifecycle#відповідь-без-даних).

## Крок 8. Контракт і маршрути

Кожен HTTP-маршрут застосунку оголошено через контракт, зі схемами поруч ([ADR 0005](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0005-route-contracts.md), [Маршрутизація](/backend/routing#http-маршрути-defineroute)). Хелпер маршруту без контракту (`defineRawRoute`) у коді застосунку забороняє ESLint, а маршрут без контракту, без схем поруч чи без схеми відповіді не пройде тест [`route-contracts.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/route-contracts.spec.ts). Для нотаток потрібні три частини: контракт у `shared`, `routes.ts` фічі й один рядок у таблиці маршрутів.

**Контракт.** Він описує метод, повний шлях під API-префіксом і типи тіла, query й відповіді. Схеми імпортуються лише як типи (`import type`), тож у браузерний бандл вони не потрапляють. Зразок — [push-subscriptions.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/push-subscriptions.ts):

```ts
// packages/shared/src/contracts/notes.ts
import type { CreateNoteInputSchema } from '../schemas/note/create-note.js'
import type { CreateNoteResponse, GetNotesResponse } from '../responses/note-controller.js'
import { contract } from './core.js'

export const noteContracts = {
    list: contract<undefined, undefined, GetNotesResponse>()('get', '/notes'),
    create: contract<typeof CreateNoteInputSchema.inferIn, undefined, CreateNoteResponse>()(
        'post',
        '/notes',
    ),
} as const
```

Експортуйте групу з [packages/shared/src/contracts/index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/index.ts) (звідти її імпортують як `shared/contracts`) (перебудова `shared` не потрібна):

```ts
export { noteContracts } from './notes.js'
```

**Маршрути фічі.** Один виклик `defineRoute` зв'язує контракт з його runtime-схемами й handler; компілятор звіряє їх між собою саме там. Маршрути лише для користувача, що увійшов, оголошуються через `defineAuthenticatedRoute` всередині `authenticatedGroup`, зразок — [notifications/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/notifications/routes.ts):

```ts
// packages/backend/src/app/features/notes/routes.ts
import { CreateNoteInputSchema } from 'shared/schemas'
import { CreateNoteResponseSchema, GetNotesResponseSchema } from 'shared/responses'
import { noteContracts as contracts } from 'shared/contracts'

import {
    authenticatedGroup,
    defineAuthenticatedRoute,
    fromResult,
} from '#app/routing/contract-route.js'
import NoteController from './note-controller.js'

export const noteRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: contracts.list,
            schemas: { response: GetNotesResponseSchema },
            handler: fromResult(NoteController.getNotes),
            description: 'List notes of the current user',
        }),
        defineAuthenticatedRoute({
            contract: contracts.create,
            schemas: { body: CreateNoteInputSchema, response: CreateNoteResponseSchema },
            handler: fromResult(NoteController.createNote),
            description: 'Create a note for the current user',
        }),
    ],
    description: 'Note routes',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'notes',
})
```

**Таблиця маршрутів.** [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/http-routes.ts) лише збирає маршрути фіч. Імпортуйте групу й додайте її останнім елементом масиву, перед `] satisfies HttpRouteList`:

```ts
import { noteRoutes } from '#app/features/notes/routes.js'
// ...
    noteRoutes,
] satisfies HttpRouteList
```

`http-routes.ts` — єдиний модуль поза фічею, якому можна імпортувати її `routes.ts` (`layering.spec.ts`).

`url`, `method`, `validator` і `ResponseSchema` у маршруті не пишуться: метод і шлях `defineRoute` бере з контракту, схеми — зі `schemas`. Шлях контракту `/notes` має починатися з префікса групи `notes`, інакше сервер не стартує. `schemas` звіряється з контрактом: якщо вхід `CreateNoteInputSchema` розійдеться з типом тіла контракту або `list` лишиться без схеми `response`, `pnpm typecheck` впаде на цьому рядку `schemas:`. Тип payload обробника — вихід схеми `body`, а його відповідь звіряється зі схемою `response`: якщо `createNote` поверне щось інше, `tsc` впаде на рядку `handler:`.

`authenticatedGroup` запускає `middlewares` групи (`session_web` + `csrf_guard`, той самий набір, що в групи `avatar`), далі `auth_guard`, і handler ніколи не викликається без користувача, що увійшов (`401`). Отже, `POST` вимагає сесії й CSRF-токена (деталі — у [Маршрутизації](/backend/routing) і [Middleware](/backend/middlewares)). Група, де є й анонімні маршрути, оголошує їх через `defineRoute`, а захищений загортає в `signedInRoute(defineAuthenticatedRoute(...))`.

**Адмінському маршруту** потрібен дозвіл: додайте його в `permissions` групи (`permissions: ['kb.write']`, перевіряється як `can:kb.write` після `auth_guard`) або в `middlewares` маршруту (`['can:kb.write']`; для WS — `ws_can:<дозвіл>`), новий дозвіл — у каталог `shared/src/access`. Маршрут і його дозвіл впишіть у незалежну таблицю `HTTP_ROUTE_PERMISSION` (WS: `WS_ROUTE_PERMISSION`) у [`route-permissions.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/route-permissions.spec.ts), інакше тест матриці впаде. Докладніше: [Як додати роль або дозвіл](/reference/roles-capabilities#як-додати-роль-або-дозвіл).

Імена middleware типізовані: маршрут і його група приймають лише імена HTTP-ядра (`HttpMiddlewareName`), тож описка, дозвіл поза каталогом чи ім'я `ws_can:` в HTTP-маршруті не пройдуть `tsc`. Так само `queryArrays`: лише ключі query контракту ([Маршрутизація](/backend/routing#доступ-і-обмеження)).

Якщо додаєте оновлення або видалення нотатки: для часткового оновлення оголосіть контракт `'patch'` з типом тіла і схемою `body` у `schemas`, а для видалення — контракт `'delete'` зі шляхом `'/notes/:id'` і без тіла, бо `DELETE` тіло не читає ([Методи і тіло запиту](/backend/routing#методи-і-тіло-запиту)). Handler читає `:id` як `ParamsOf<typeof noteContracts.remove>` і розбирає через `NoteId.parse`.

**Виклик з фронтенду.** Фронтенд викликає маршрути лише через [`callApi`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/api-client.ts) (прямі `baseApi.http`/`baseApi.upload` поза `utils/api-client.ts` забороняє ESLint). Неправильне тіло чи зайве поле — помилка компіляції у фронтенді:

```ts
// packages/frontend/src/utils/api.ts
import type { CreateNoteInput } from 'shared/schemas'
import { noteContracts } from 'shared/contracts'

export const noteApi = {
    list: () => callApi(noteContracts.list),
    create: (body: CreateNoteInput) => callApi(noteContracts.create, { body }),
}
```

## Крок 9. Тест сервісу

Тести сервісів лежать поряд із кодом і мокають модуль repository своєї фічі через `vi.mock`, як у [push-subscription-service.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-service.spec.ts). БД для них не потрібна.

```ts
// packages/backend/src/app/features/notes/note-service.spec.ts
import { Result } from 'better-result'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { uid } from '../../../test-support/ids.js'

const noteRepositoryMock = {
    create: vi.fn(),
    findByUserId: vi.fn(),
}

vi.mock('./note-repository.js', () => ({
    noteRepository: noteRepositoryMock,
}))

async function loadNoteService() {
    return import('./note-service.js')
}

afterEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
})

describe('noteService', () => {
    it('returns serialized notes of the user', async () => {
        noteRepositoryMock.findByUserId.mockResolvedValue([
            {
                id: 1n,
                userId: uid(7),
                title: 'Hello',
                body: null,
                createdAt: new Date('2026-01-01T00:00:00.000Z'),
            },
        ])

        const { noteService } = await loadNoteService()
        const result = await noteService.getNotes(uid(7))

        expect(noteRepositoryMock.findByUserId).toHaveBeenCalledWith(uid(7))
        // The value of an ok result, the result itself otherwise (and the assertion fails).
        expect(Result.isOk(result) ? result.value.notes : result).toMatchObject([
            { id: '1', title: 'Hello', body: null },
        ])
    })

    it('creates a note with body defaulting to null', async () => {
        noteRepositoryMock.create.mockImplementation((data: Record<string, unknown>) =>
            Promise.resolve({ id: 2n, createdAt: new Date(), ...data }),
        )

        const { noteService } = await loadNoteService()
        const result = await noteService.createNote(uid(7), { title: 'Todo' })

        expect(noteRepositoryMock.create).toHaveBeenCalledWith({
            userId: uid(7),
            title: 'Todo',
            body: null,
        })
        expect(Result.isOk(result) ? result.value.note.id : result).toBe('2')
    })

    // An unexpected failure is not a Result: it reaches the HTTP layer, which answers 500.
    it('lets a repository failure through: the HTTP layer answers 500', async () => {
        noteRepositoryMock.findByUserId.mockRejectedValue(new Error('db down'))

        const { noteService } = await loadNoteService()

        await expect(noteService.getNotes(uid(7))).rejects.toThrow('db down')
    })
})
```

Transformer тут не мокається, тож тест перевіряє реальну серіалізацію (`1n` → `"1"`).

## Крок 10. Перевірка

```bash
pnpm typecheck
pnpm --filter backend test
npx eslint packages/backend/src/app/features/notes packages/backend/src/app/routes \
  packages/shared/src/schemas/note packages/shared/src/responses/note-controller.ts \
  packages/shared/src/contracts/notes.ts
```

`pnpm typecheck` сам збирає `shared`, а Vitest читає його вихідний код: ручна перебудова не потрібна.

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
    "note": {
        "id": "1",
        "title": "Купити молоко",
        "body": "2 літри",
        "created_at": "2026-10-25T15:23:05.794Z"
    },
    "status": "success"
}
```

Статус `200`. `created_at` — завжди UTC (`Z`): transformer віддає `toISOString()`, незалежно від часового поясу сервера. Без поля `body` нотатка теж створюється, і в відповіді буде `"body": null`.

**Отримати список** (найновіші першими):

```bash
curl -s -b cookies.txt $B/notes
```

```json
{
    "notes": [
        {
            "id": "2",
            "title": "Подзвонити",
            "body": null,
            "created_at": "2026-10-25T15:23:05.810Z"
        },
        {
            "id": "1",
            "title": "Купити молоко",
            "body": "2 літри",
            "created_at": "2026-10-25T15:23:05.794Z"
        }
    ],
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
- **Кидання винятків із сервісу.** Повертайте `Result.err(...)`, а HTTP-статус виставить `mapControllerError`.

## Фонова задача

Фіча, якій потрібна періодична робота (чистка, retention), отримує задачу за розкладом поверх методу сервісу: `defineJob` в `app/scheduler/jobs/`, реєстрація в `jobs/index.ts`, `ctx.checkpoint()` передається до кожного SQL-кроку. Задача мусить бути ідемпотентною і безпечною для одночасного запуску двох копій. Див. [Фонові задачі](/backend/scheduler#як-додати-задачу).

::: tip Наступний крок
[Свій проєкт на шаблоні](/guide/your-project): перейменування, інтерфейс і вибір інтеграцій для вашого продукту.
:::

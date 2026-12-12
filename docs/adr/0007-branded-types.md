# ADR 0007: брендовані типи для id, секретів і одиниць

- **Статус:** прийнято 2026-11-25; реалізація — feat-262 (спільний валідатор id і `shared/brand`), feat-263 і далі.
- **Дата запису:** 2026-11-25.
- **Джерело:** план [`docs/plan/branded-types-plan.md`](https://github.com/Blazheiko/vibe-template/blob/history-2026-12/docs/plan/branded-types-plan.md) (редакція 5, рішення Р1–Р13), task
  list [`docs/plan/branded-types-tasks.md`](https://github.com/Blazheiko/vibe-template/blob/history-2026-12/docs/plan/branded-types-tasks.md).

## Контекст

Id рядків БД — це `bigint` у бекенді й рядок на дроті. У `app/` було 203 параметри `…Id: bigint` і 186 `…Id: string`,
близько 32 сигнатур із двома id одного примітивного типу, і порядок аргументів між шарами був різний: сервіс приймав
`(userId, subscriptionId)`, а викликав репозиторій з `(id, userId)`. Переставлені аргументи компілювалися. Так само
`string` були і сирий токен, і його хеш, а `number` — мілісекунди й секунди.

## Рішення

1. **Бренд, а не клас (Р1).** Value object — це брендований примітив плюс модуль-конструктор (`parse…` → `T | null`,
   `as…` для довірених джерел). Значення лишаються `bigint` / `string` / `number`: вони без перетворень ходять через
   JSON, Redis і Drizzle, а поведінку несуть функції модуля.
2. **Один тип `Brand` (Р2).** `Brand<T, Id>` у [`shared/brand`](../../packages/shared/src/brand/index.ts) має форму
   `.brand()` ArkType; [`brands/type-checks.ts`](../../packages/shared/src/brands/type-checks.ts) перевіряє двосторонню
   рівність під час збірки. `shared/brand` не імпортує бібліотек, тож браузер може брати його як значення.
3. **Бренд id для кожної сутності, лише на бекенді (Р3).** `UserId = Brand<bigint, 'UserId'>` тощо оголошено в
   [`database/ids.ts`](../../packages/backend/src/database/ids.ts) і поставлено на колонки через Drizzle
   `.$type<…>()`, тож рядки з репозиторіїв брендовані самі. `$type` додається в тій самій фічі, що й сигнатури домену:
   брендована колонка не приймає `bigint` в `eq()` і `.values()`. На дроті id лишається рядком (`EntityId`).
4. **Конструктор для кожного бренду (Р4).** `parseUserId(raw): UserId | null`, `parseOAuthAccountId` тощо в
   [`app/shared/domain/ids.ts`](../../packages/backend/src/app/shared/domain/ids.ts); публічного `parseId<B>` немає, бо він дозволяв
   би викликачеві обрати бренд, тобто був би тим самим приведенням. Перевірку робить `isValidEntityId` (feat-262).
   `toEntityId` перетворює id на рядок у трансформерах.
5. **Зовнішнє значення стає брендом лише через схему або конструктор (Р10).** Приведення до бренду (`as UserId`,
   `<UserId>x`, `as unknown as UserId`) дозволене лише в модулях-конструкторах: `shared/src/brand/**`,
   `database/ids.ts`, `app/shared/domain/**` і тестах. Модулі `app/shared/domain/**` не мають `#`-імпортів, бо `database/schema.ts`
   імпортує їх відносно, а drizzle-kit виконує схему без аліасів.
6. **Порядок аргументів (Р11): спершу scope (власник), потім ключ рядка, потім дані** — `findForUser(userId, id)`,
   `updateByEndpoint(userId, endpoint, data)`. Два id одного бренду (адміністратор і цільовий користувач) передаються
   лише об'єктом-параметром.
7. **Бренд лише на межі app (Р13).** Vendor-типи сесії (`SessionData`, `SessionInfo`) лишаються з `userId: string`;
   `UserId` з'являється через `parseUserId` там, де app читає id із сесії, а запис у сесію йде через `toEntityId`.
   Сесія з невалідним `userId` вважається без користувача.

## Розглянуті альтернативи

- **Класи value objects.** Відхилено: `bigint` і рядки мали б загортатися й розгортатися на кожній межі (JSON, Redis,
  Drizzle), а поведінки, яка потребувала б класу, немає.
- **Один бренд `EntityId` для всіх id на бекенді.** Відхилено: він ловить лише формат, а переставлені id різних
  сутностей лишаються взаємозамінними.
- **Generic `parseId<B>`.** Відхилено: викликач сам обирає бренд, і це той самий неперевірений cast.
- **Бренд у vendor-типах сесії.** Відхилено: vendor-ядро не знає app-брендів, а JSON із Redis отримав би бренд через
  `as` без перевірки.

## Наслідки

- Переставлені id різних сутностей не компілюються; тести типів (`@ts-expect-error`) фіксують це для кожної пари.
- Нова сутність отримує id одним оголошенням у `database/ids.ts` (`defineRowId`, доповнення 2026-12-07) і `$type`
  у схемі (`documentation/backend/adding-a-feature.md`, скіл `backend-feature`).
- `$type` змінює лише типи: `db:generate` не створює міграції.
- Приведення до бренду поза конструкторами ловить ESLint-правило `no-brand-cast` (feat-263).
- feat-327: те саме правило ловить type predicate (`v is T`) на брендований тип поза модулями-конструкторами (їх список
  `CONSTRUCTOR_MODULES` — у самому правилі) і вимагає `eslint-disable-next-line … -- <причина>` для `as unknown as`;
  діє також у `landing` і діяло в `api-playground`, поки той був пакетом монорепо (з feat-425 — окремий репозиторій без
  брендованих типів і без цього правила).
- feat-331: бренди predicate порівнюються за id (`Id` з `Brand<T, Id>`): predicate дозволений поза модулями-конструкторами,
  лише коли параметр уже несе всі бренди цільового типу. Тож `(v: RawToken): v is TokenHash` чи запис, у якого
  `email: string` стає `NormalizedEmail`, — теж помилка, а звуження `(v: UserId | null): v is UserId` — ні.
- Відповіді й broadcast-події несуть `EntityId`, `IsoDateTime`, `Cursor` і `SessionPublicId` (feat-268): бекенд
  брендує значення через `toEntityId`, `toIsoDateTime` і конструктори `app/shared/domain/wire.ts`, фронтенд отримує типи з
  `shared/responses`, а правило `no-brand-cast` діє й у `packages/frontend`. Брендоване поле query надсилається
  рядком (`QueryWireValue` знімає бренд). На фронтенді id різних сутностей лишаються одним `EntityId`.

## Доповнення 2026-12-07 (feat-367): id рядка — одне оголошення

План `docs/plan/template-simplification-plan.md`, Ф3. Нова таблиця вимагала чотирьох правок у двох файлах: тип у
`database/ids.ts`, а в `app/shared/domain/ids.ts` — реекспорт, `parseXId` і рядок об'єднання `RowId`. Тепер — одне місце:

```ts
// packages/backend/src/database/ids.ts
export const NoteId = defineRowId('NoteId')
export type NoteId = RowIdOf<typeof NoteId>
```

- **Р1 і Р4 по суті ті самі.** Значення `NoteId` — модуль-конструктор бренду: `NoteId.parse(raw): NoteId | null` (було
  `parseNoteId`) і `NoteId.of(raw)` для id, який записав сам застосунок або БД (було `asUserId`,
  `asSupportArticleId`…; кидає на не-id). Бренд фіксує виклик `defineRowId('NoteId')`, а не викликач: generic
  `parseId<B>` так і не з'явився, приведення — лише всередині `defineRowId` у `database/ids.ts`.
- **`RowId` — будь-який бренд `bigint`** (`Brand<bigint, string>`), а не перелік: голий `bigint` під нього не підходить,
  а інших брендів `bigint`, крім id, немає. `toEntityId` не потребує правки для нової таблиці.
- `app/shared/domain/ids.ts` реекспортує `database/ids.ts` і тримає лише нетипові id (`SmsChallengeId` — рядок-nanoid) та
  `toEntityId`.
- `shared/brand` і `shared/brands` лишаються окремо (Р2): перший без ArkType, його імпортує фронтенд як значення.

---
sidebar:
    group: backend
    order: 35
    label: Маніфести модулів
---

# Маніфести модулів і профілі

Модуль (див. [Архітектура, «Модулі»](/backend/architecture#модулі-app-modules)) описаний даними: маніфест [`modules/<назва>/module.json`](https://github.com/Blazheiko/vibe-template/tree/main/modules) перелічує все, що йому належить, а скрипт прибирає модуль із дерева або повертає його з шаблону. Системи плагінів немає: маніфест лише називає наявні файли й рядки. Код: [`scripts/modules.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/modules.mjs).

Маніфести мають два модулі: `ai` і `support` (`support` залежить від `ai`).

## Маніфест

| Поле             | Що містить                                                                                                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`           | назва модуля, така сама, як його папка в `modules/`                                                                                                                                                    |
| `description`    | одне речення                                                                                                                                                                                           |
| `requires`       | модулі, без яких він не працює: `support` → `["ai"]`                                                                                                                                                   |
| `files`          | його файли й папки від кореня репозиторію (папка закінчується на `/`): бекенд, фронтенд, тести, e2e                                                                                                    |
| `slots`          | його рядки в точках складання: `{ file, slot, lines, after? }`; `slot` — назва з `// @module-slot <назва>` або `imports` для `// @module-imports`; `after` — модулі, чий блок стоїть перед його блоком |
| `env`            | `{ file, variables }`: його env-змінні й файл, де вони описані (`.env.optional.example`)                                                                                                               |
| `packages`       | `{ "<package.json>": { dependencies, scripts } }`: пакети й скрипти, які використовує лише він                                                                                                         |
| `migrations`     | папки його міграцій ([ADR 0008](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0008-module-migrations-split.md))                                                                        |
| `sql`            | власний SQL поза Drizzle snapshot (для `support` — `pgvector.sql`, з якого починається його міграція)                                                                                                  |
| `infrastructure` | вимоги до інфраструктури: `support` → `{ "postgres": "pgvector" }` (`POSTGRES_IMAGE` з pgvector)                                                                                                       |
| `docs`           | сторінки документації, що належать модулю                                                                                                                                                              |
| `inBase`         | `{ path, what }`: що з модуля ще лежить у базових файлах (таблиці в `schema.ts`, контракти в `shared`, тексти локалей)                                                                                 |

Модуль займає в кожному слоті один блок одразу під якорем; блоки кількох модулів ідуть там поспіль. Без `after` блок стає одразу під якір; з `after` — після останнього блоку названого модуля, тож порядок не залежить від того, в якому порядку модулі додано (у `routes` `support` іде перед `ai`, у `config` — `ai` перед `support`).

## Профілі

[`modules/profiles.json`](https://github.com/Blazheiko/vibe-template/blob/main/modules/profiles.json) — єдиний перелік модулів кожного профілю: `base` — жодного, `full` — `ai` і `support`. Його читає лише `new-project`; згенерований проєкт записує фактичний склад у `.template.json`. Кожен профіль має містити модулі, яких потребують його модулі, а `full` — усі модулі. Частина застосунку без маніфесту лишається в обох профілях.

## Перевірка: `make verify-modules`

Входить у `make check` (`check-static`), pnpm-еквівалент — `pnpm modules:check`. Падає, коли:

- шляху, названого маніфестом, немає, або файл належить двом маніфестам (зокрема запис усередині папки іншого);
- файл у `packages/backend/src/app/modules/<назва>/` чи `packages/frontend/src/modules/<назва>/` не входить у маніфест `<назва>`;
- слот трапляється у своєму файлі не рівно один раз, або рядків модуля немає одразу під ним (серед блоків інших модулів цього слота);
- env-змінної, залежності пакета чи скрипту немає там, де каже маніфест;
- `requires` називає невідомий модуль або утворює цикл; профіль називає невідомий модуль або не містить модуля, якого потребують його модулі; у `full` бракує модуля.

Правила межі ([`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/layering.spec.ts), [`module-boundary.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/__tests__/module-boundary.spec.ts)) беруть файли й `requires` кожного модуля з маніфестів.

## Прибрати модуль і повернути його

```bash
node scripts/modules.mjs strip support --root <дерево>
node scripts/modules.mjs add support --from <шаблон> --root <дерево>
```

- `strip` видаляє `files` модуля і його рядки в слотах (і папки, що лишилися порожніми). Зупиняється, поки в дереві лишається модуль, який потребує видалюваного (`strip ai` за наявного `support`).
- `add` копіює файли модуля з дерева шаблону й повертає його рядки в слоти. Маніфести беруться з шаблону. Зупиняється, коли потрібного модуля немає ні в дереві, ні серед доданих разом (`add support` без `ai`), коли файл модуля вже зайнятий, або коли слота немає чи в ньому вже є його рядки.
- Обидві — операції над файлами, без БД. Усе перевіряється до першого запису, потім застосовується повністю або ніяк: на збої посередині кожен крок відкочується (змінені файли отримують свої байти назад, нові файли й папки зникають, видалені повертаються); якщо не вдався й відкат, помилка каже відновити вручну (`git status`, `git checkout`, `git clean`).
- `strip X`, потім `add X` повертає файли й рядки слотів байт у байт (тест у [`scripts/modules.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/modules.test.mjs) для `ai`, `support` і обох разом).
- Модуль є в дереві, коли там є його перший файл.

Механізм плану й відкату та перевірку дрейфу міграцій поділяє з [`pnpm gen:resource`](/backend/gen-resource): [`scripts/change-plan.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/change-plan.mjs).

::: warning План
`env`, `packages`, `migrations`, `sql`, `infrastructure`, `docs` і `inBase` оголошено й перевірено, але `strip` / `add` їх ще не застосовують: це робота `make new-project NAME=… PROFILE=base|full` (feat-401: узгоджений ланцюжок міграцій, `POSTGRES_IMAGE`, лендинг) і `pnpm template:add` у згенерованому проєкті (feat-402: нова міграція, `.env.example`, `.env`, `.template.json`, перевірка дрейфу). Доти дерево після `strip` — не робочий застосунок: вміст з `inBase` (таблиці, контракти, тексти) лишається в базових файлах.
:::

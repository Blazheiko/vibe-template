---
sidebar:
    group: backend
    order: 35
    label: Маніфести модулів
---

# Маніфести модулів і профілі

Модуль (див. [Архітектура, «Модулі»](/backend/architecture#модулі-app-modules)) описаний даними: маніфест [`modules/<назва>/module.json`](https://github.com/Blazheiko/vibe-template/tree/main/modules) перелічує все, що йому належить, а скрипт прибирає модуль із дерева або повертає його з шаблону. Системи плагінів немає: маніфест лише називає наявні файли й рядки. Код: [`scripts/modules.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/modules.mjs).

Маніфести мають сім модулів: `ai`, `support` (залежить від `ai`), `oauth` (вхід через провайдерів OAuth), `push` (web push: підписки й доставка), `sentry` (звіти про помилки бекенду й фронтенду в Sentry), `pwa` (service worker і пункт встановлення; його вимагає `push`) і `themes` (додаткові палітри); те, що `oauth`, `push` і `sentry` додають до бази, іде через [порти й слоти](/backend/architecture#модулі-app-modules). Типи задач черги модуль додає в слот `queue-jobs` реєстру [`app/queue/jobs/index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/queue/jobs/index.ts) через свій `queue-jobs.ts`: `oauth` — лист прив'язки провайдера `oauth.verify-link`; без модуля тип не зареєстровано, і його рядки, якщо лишилися, не захоплюються. Модуль без таблиць (`pwa`, `sentry`, `themes`) не має міграції, і `template:add` її не генерує.

## Маніфест

| Поле             | Що містить                                                                                                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`           | назва модуля, така сама, як його папка в `modules/`                                                                                                                                                    |
| `description`    | одне речення                                                                                                                                                                                           |
| `requires`       | модулі, без яких він не працює: `support` → `["ai"]`, `push` → `["pwa"]`                                                                                                                               |
| `files`          | його файли й папки від кореня репозиторію (папка закінчується на `/`): бекенд (зокрема його таблиці в `database/modules/<назва>.ts`), фронтенд, тести, e2e                                             |
| `slots`          | його рядки в точках складання: `{ file, slot, lines, after? }`; `slot` — назва з `// @module-slot <назва>` або `imports` для `// @module-imports`; `after` — модулі, чий блок стоїть перед його блоком |
| `edits`          | `{ file, with, without }`: базовий текст, що згадує модуль, і текст без нього; `support` згадує pgvector на лендингу (`packages/landing/src/content/{en,uk,pl}.ts`)                                    |
| `env`            | `{ file, variables }`: його env-змінні й файл, де вони описані (`.env.optional.example`)                                                                                                               |
| `packages`       | `{ "<package.json>": { dependencies, scripts } }`: пакети й скрипти, які використовує лише він                                                                                                         |
| `migrations`     | папки його міграцій ([ADR 0008](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0008-module-migrations-split.md))                                                                        |
| `sql`            | власний SQL поза Drizzle snapshot (для `support` — `pgvector.sql`, з якого починається його міграція)                                                                                                  |
| `infrastructure` | вимоги до інфраструктури: `support` → `{ "postgres": "pgvector" }` (`POSTGRES_IMAGE` з pgvector)                                                                                                       |
| `docs`           | сторінки документації, що належать модулю                                                                                                                                                              |
| `inBase`         | `{ path, what }`: що з модуля ще лежить у базових файлах (контракти в `shared`, дозволи, тексти локалей)                                                                                               |

Модуль займає в кожному слоті один блок одразу під якорем; блоки кількох модулів ідуть там поспіль. Без `after` блок стає одразу під якір; з `after` — після останнього блоку названого модуля, тож порядок не залежить від того, в якому порядку модулі додано (у `routes` `support` іде перед `ai`, у `config` — `ai` перед `support`).

## Профілі

[`modules/profiles.json`](https://github.com/Blazheiko/vibe-template/blob/main/modules/profiles.json) — єдиний перелік модулів кожного профілю: `base` — жодного, `full` — `ai`, `support`, `oauth`, `pwa`, `push`, `sentry` і `themes`. Його читає лише [`make new-project`](/guide/new-project); згенерований проєкт записує фактичний склад у `.template.json` і файлу профілів не має (його перевірка пропускає правила профілів). Кожен профіль має містити модулі, яких потребують його модулі, а `full` — усі модулі. Частина застосунку без маніфесту лишається в обох профілях.

## Перевірка: `make verify-modules`

Входить у `make check` (`check-static`), pnpm-еквівалент — `pnpm modules:check`. Падає, коли:

- шляху, названого маніфестом, немає, або файл належить двом маніфестам (зокрема запис усередині папки іншого);
- файл у `packages/backend/src/app/modules/<назва>/` чи `packages/frontend/src/modules/<назва>/` не входить у маніфест `<назва>`;
- слот трапляється у своєму файлі не рівно один раз, або рядків модуля немає одразу під ним (серед блоків інших модулів цього слота);
- тексту правки немає у своєму файлі рівно один раз (`with`, поки модуль у дереві, `without`, коли його немає);
- env-змінної, залежності пакета чи скрипту немає там, де каже маніфест;
- `requires` називає невідомий модуль або утворює цикл; профіль називає невідомий модуль або не містить модуля, якого потребують його модулі; у `full` бракує модуля.

Правила межі ([`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/layering.spec.ts), [`module-boundary.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/__tests__/module-boundary.spec.ts)) беруть файли й `requires` кожного модуля з маніфестів. Модуль звертається до модуля, якого потребує, через його `index.ts` або його таблиці (`database/modules/<назва>.ts`): сід `support` пише промпти `ai`. Базові тести, що перелічують увесь застосунок (маршрути, контракти, задачі, перевірки env, меню, адмін-сторінки), не чекають того, що додав би модуль, якого в дереві немає.

## Прибрати модуль і повернути його

```bash
node scripts/modules.mjs strip support --root <дерево>
node scripts/modules.mjs add support --from <шаблон> --root <дерево>
```

- `strip` видаляє `files` модуля, його рядки в слотах (і папки, що лишилися порожніми) і повертає його правки до тексту без нього. Зупиняється, поки в дереві лишається модуль, який потребує видалюваного (`strip ai` за наявного `support`).
- `add` копіює файли модуля з дерева шаблону й повертає його рядки в слоти й знову робить його правки. Маніфести беруться з шаблону. Зупиняється, коли потрібного модуля немає ні в дереві, ні серед доданих разом (`add support` без `ai`), коли файл модуля вже зайнятий, або коли слота немає чи в ньому вже є його рядки.
- Обидві — операції над файлами, без БД. Усе перевіряється до першого запису, потім застосовується повністю або ніяк: на збої посередині кожен крок відкочується (змінені файли отримують свої байти назад, нові файли й папки зникають, видалені повертаються); шлях, який процес не може записати (права доступу), команда відмовляє до першої зміни; якщо відкат кроку все ж не вдається, решта кроків однаково відкочується, а помилка перелічує кожен невдалий, щоб відновити вручну (`git status`, `git checkout`, `git clean`).
- `strip X`, потім `add X` повертає файли й рядки слотів байт у байт (тест у [`scripts/modules.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/modules.test.mjs) для `ai`, `support`, `oauth`, `push`, `pwa`, `sentry`, `themes` і всіх разом).
- Записи файлів модуля в [`eslint-suppressions.json`](https://github.com/Blazheiko/vibe-template/blob/main/eslint-suppressions.json) (ratchet правила `no-unsafe-type-assertion`) ідуть разом із файлами: `strip` їх прибирає, `add` повертає з шаблону, тож у проєкті без модуля там немає записів про відсутні файли, а проєкт, що повернув модуль, і далі проходить lint.
- Модуль є в дереві, коли там є його перший файл.

Механізм плану й відкату та перевірку дрейфу міграцій поділяє з [`pnpm gen:resource`](/backend/gen-resource): [`scripts/change-plan.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/change-plan.mjs).

`strip` / `add` змінюють лише файли, рядки слотів і правки. Решту застосовує [`make new-project`](/guide/new-project), коли прибирає модуль з нового проєкту: міграції (ланцюжок з'єднано над ними), маніфест, `packages`, `env` і `POSTGRES_IMAGE` за `infrastructure`. Те, що називає `inBase`, лишається в базових файлах, і проєкт без модуля працює.

У згенерованому проєкті [`pnpm template:add`](/guide/template-add) додає модулі разом із рештою: модуль із версії шаблону з `.template.json`, перевірка дрейфу, нова міграція на кожен модуль у кінці ланцюжка (власний SQL першим), `packages`, `env`, `POSTGRES_IMAGE` і `.template.json` — одним планом, повністю або ніяк.

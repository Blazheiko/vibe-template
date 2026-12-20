---
sidebar:
    group: reference
    order: 30
---

# Toolchain

Тут зібрано версії інструментів, місця, де їх закріплено, і налаштування компілятора, лінтера та форматера. Короткі правила оновлення наведено в розділі Toolchain Notes файлу [`AGENTS.md`](https://github.com/Blazheiko/vibe-template/blob/main/AGENTS.md).

## Версії

| Інструмент                      | Версія                                     | Де закріплено                                                                                                                                                                                                                                                                                                                 |
| ------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js                         | `^24.22.2` (engines), `24.22.2` (`.nvmrc`) | [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json) `engines.node`, [`.nvmrc`](https://github.com/Blazheiko/vibe-template/blob/main/.nvmrc)                                                                                                                                                   |
| pnpm                            | `>=9.0.0` (engines), `pnpm@9.15.0`         | `engines.pnpm` і `packageManager` у [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json)                                                                                                                                                                                                       |
| TypeScript                      | `6.0.3` (точно)                            | корінь, [`backend`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json), [`frontend`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json), [`documentation`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/package.json) та інші пакети |
| ESLint                          | `^10.14.0`                                 | [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json)                                                                                                                                                                                                                                           |
| typescript-eslint               | `^8.72.1`                                  | [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json) + `pnpm.overrides`                                                                                                                                                                                                                        |
| Prettier                        | `^3.9.10`                                  | [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json)                                                                                                                                                                                                                                           |
| drizzle-orm / drizzle-kit       | `1.0.0-rc.5` (точно)                       | [`packages/backend/package.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json)                                                                                                                                                                                                         |
| Vitest                          | `^5.0.5`                                   | [`backend`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json), [`frontend`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json)                                                                                                                            |
| Playwright (`@playwright/test`) | `^1.64.1`                                  | [`packages/frontend/package.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json)                                                                                                                                                                                                       |
| Vue / Vite                      | `^3.5.44` / `^8.4.4`                       | [`frontend`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json)                                                                                                                                                                                                                             |
| VitePress                       | `1.6.4` (точно)                            | [`documentation/package.json`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/package.json)                                                                                                                                                                                                               |

::: warning
`engines.node` дозволяє будь-яку `24.x` від `24.22.2`, а `.nvmrc` вказує саме `24.22.2`: CI ставить цю версію, тож мінімальна дозволена версія і версія CI збігаються. [`Dockerfile`](https://github.com/Blazheiko/vibe-template/blob/main/Dockerfile) ставить ту саму версію (`ARG NODE_VERSION`) в обох етапах і падає, якщо `node -v` інша. Оновлюйте `.nvmrc`, `engines` і `NODE_VERSION` разом.
:::

## uWebSockets.js

`uWebSockets.js` ставиться з GitHub за тегом (`github:uNetworking/uWebSockets.js#v20.72.0` у `packages/backend/package.json`); у реєстрі npm його немає. Номер релізу обгортки і версія C++-ядра uWebSockets різні: `v20.72.0` містить ядро `v20.81.0`. Пакет несе готові бінарні модулі під кілька ABI Node (`uws_<platform>_<arch>_<abi>.node`), Node 24 — це ABI 137. Патчів немає: ESM-точку входу, яку виправляв патч для `v20.71.0` ([#1356](https://github.com/uNetworking/uWebSockets.js/issues/1356)), полагоджено в `v20.72.0`.

Після оновлення пакета очистіть кеш vitest: `pnpm --filter backend exec vitest --clearCache`. Його кеш модулів (`node_modules/.vitest-cache`) пам'ятає шлях до старої версії, а pnpm лишає її в `node_modules/.pnpm`, тож локальні тести можуть пройти на старому бінарнику. CI цей кеш не зберігає.

## `pnpm.overrides`

Корінь [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json) примусово ставить `@typescript-eslint/utils`, `typescript-estree`, `project-service` і `tsconfig-utils` на `^8.72.1`. Так транзитивні залежності тримаються на лінії, сумісній з TypeScript 6. За правилом `AGENTS.md` ці overrides оновлюють разом із `typescript-eslint`.

Решта записів — нижні межі безпеки для транзитивних залежностей (`vite` усередині VitePress, `semver`, `minimatch`, `glob`, `ws`, `hono` та інші). Причину і дату перегляду кожного запису наведено поруч, у полі `//pnpm.overrides` того самого [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json); новий override додають разом із таким записом.

## TypeScript

Спільна база лежить у [`tsconfig.base.json`](https://github.com/Blazheiko/vibe-template/blob/main/tsconfig.base.json): `target`/`lib` `ES2022`, `module` і `moduleResolution` `NodeNext`. Крім `strict: true`, увімкнено:

- `noUncheckedIndexedAccess`: доступ за індексом повертає `T | undefined`;
- `exactOptionalPropertyTypes`: опційне поле не можна явно присвоїти `undefined`;
- `noPropertyAccessFromIndexSignature`: index signature читається тільки як `obj["key"]` (тому `process.env` читають як `env['LOG_LEVEL']` у [`config/logging.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/logging.ts); більшість конфіг-модулів читають змінні через `createEnvReader`, наприклад `reader.bool('CSRF_ENFORCE', true)` у [`config/csrf.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/csrf.ts));
- `noImplicitReturns`, `noUnusedLocals`, `noUnusedParameters`;
- `isolatedModules` і `verbatimModuleSyntax`: імпорти лише типів мають бути `import type`.

Frontend і landing спираються на `@vue/tsconfig` та `@tsconfig/node24` і вмикають ті самі прапорці у своїх `tsconfig*.json`. Єдиний записаний виняток: `noPropertyAccessFromIndexSignature` вимкнено в `packages/frontend/tsconfig.app.json` і `tsconfig.vitest.json` (157 помилок TS4111 у 30 файлах: `$slots` у шаблонах Vue, `import.meta.env`, guards для payload). `skipLibCheck` увімкнено скрізь: декларації залежностей не перевіряються.

Тест [`scripts/tsconfig-flags.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/tsconfig-flags.test.mjs) (частина `pnpm test:scripts`, отже й `make check`) знаходить кожен `tsconfig*.json` репозиторію, читає фактичні `compilerOptions` через TypeScript API (з `extends`) і перевіряє обов'язкові прапорці. Новий tsconfig, якого немає в списку тесту, вимкнений прапорець без запису у винятках і виняток, прапорець якого вже увімкнено, валять тест; повідомлення називає файл, прапорець і очікуване значення.

Path aliases бекенду в [`packages/backend/tsconfig.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/tsconfig.json) (`#app/*`, `#config/*`, `#vendor/*`, `#database/*`, `#drizzle/*`, `#logger`) задано відносними шляхами на кшталт `./src/app/*`, **без `baseUrl`**. `baseUrl` застарів у TypeScript 6 і перестане працювати в TypeScript 7, тож повертати його не можна.

## ESLint

Плоский конфіг [`eslint.config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/eslint.config.ts) збирається через `tseslint.config(...)`:

- база: `eslint.configs.recommended`, `tseslint.configs.strictTypeChecked`, `stylisticTypeChecked`, type-aware режим через `projectService`;
- глобально як `error`: `explicit-function-return-type`, `explicit-module-boundary-types`, `no-explicit-any`, сімейство `no-unsafe-*`, `no-unsafe-type-assertion` (див. [Ratchet небезпечних приведень](#ratchet-небезпечних-приведень)), `strict-boolean-expressions` (без `allowString`/`allowNumber`/`allowNullableObject`), `switch-exhaustiveness-check`, `consistent-type-imports` (inline type imports), `consistent-type-exports`, `no-unused-vars` з ігноруванням `^_`;
- бекенд перевіряється повним профілем. Для тестів бекенду (`*.spec.ts`, `*.test.ts`, `src/test-support`) вимкнено лише `explicit-function-return-type`, `no-explicit-any`, `no-empty-function`, `require-await`, `no-non-null-assertion`, `no-dynamic-delete` і (для `*.spec.ts` / `*.test.ts`) сімейство `no-unsafe-*` — моки та фікстури; причина кожного — коментар у конфігу. Поодинокі винятки в коді позначені `eslint-disable` з поясненням;
- `packages/frontend` має власний `eslint.config.ts`. ESLint 10 бере для кожного файлу найближчий конфіг, тож його файли (і `.ts`, і `.vue`) кореневий конфіг не перевіряє — навіть під час кореневого `eslint .`;
- frontend: `vueTsConfigs.strictTypeChecked` + `stylisticTypeChecked` для `.ts` і `.vue`; `configureVueProject({ rootDir })` прив'язує пошук `.vue` до пакета, щоб кореневий запуск бачив ті самі файли. Послаблено з поясненням у конфігу: `restrict-template-expressions` дозволяє числа, `prefer-nullish-coalescing` не чіпає рядки (`||` свідомо вважає `''` відсутнім значенням); у тестах вимкнено `no-empty-function` і `no-non-null-assertion`. Проєктні правила кореня (`explicit-function-return-type`, `strict-boolean-expressions` тощо) на frontend не поширюються;
- `@vue/eslint-config-typescript` за замовчуванням (`allowComponentTypeUnsafety`) вимикає п'ять правил `no-unsafe-*` для `.ts` і `.vue`: typescript-eslint бачить компонент `.vue` без його типу. У frontend так і лишається (196 спрацювань у 50 файлах, якщо їх увімкнути); landing ставить `allowComponentTypeUnsafety: false` і має також `strict-boolean-expressions` з опціями кореня;
- тест [`scripts/eslint-guard.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/eslint-guard.test.mjs) (у `pnpm test:scripts`) читає через `ESLint.calculateConfigForFile` конфіг, який ESLint збирає для представницького файлу кожного шару (vendor і app бекенду, тести бекенду, `shared`, документація, frontend `.ts` / `.vue` / тести / e2e, landing, скрипти), і перевіряє, що `no-explicit-any`, `no-unsafe-*`, `strict-boolean-expressions`, `switch-exhaustiveness-check`, `local/no-brand-cast`, `json-boundary/no-parse-cast`, `no-unsafe-type-assertion` і `linterOptions.reportUnusedDisableDirectives` мають рівень `error`. Шар, де правило свідомо послаблено, перелічує його з причиною; запис, правило якого вже `error`, теж валить тест;
- кореневий `pnpm lint` запускає лише `eslint .`: файли frontend і landing він уже перевіряє з їхнім найближчим конфігом. Пакетні `lint` і `lint:check` лишаються для окремого запуску, наприклад `pnpm --filter frontend lint:check`, і кореневим `lint` не викликаються; вони переходять у корінь (`cd ../.. && eslint packages/frontend`), бо шляхи в `eslint-suppressions.json` рахуються від кореня.

::: info
Повний профіль кореня (зі своїми проєктними правилами) діє для `packages/shared`, бекенду та кореневих файлів. Frontend має `strictTypeChecked` + `stylisticTypeChecked` без проєктних правил кореня.
:::

### Ratchet небезпечних приведень

`@typescript-eslint/no-unsafe-type-assertion` ловить `as`, яке звужує тип (`unknown` чи ширший тип до вужчого): компілятор вірить на слово. Правило має рівень `error` у робочому коді бекенду, `shared`, frontend, landing і конфігу документації. Свідомо вимкнено з причиною в конфігу та в `eslint-guard`: тести (`*.spec.ts`, `*.test.ts`, `__tests__`, e2e) і `src/test-support` звужують щойно створені фікстури та часткові фейки; модулі-конструктори брендів ADR 0007 ([`shared/src/brand`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/brand/index.ts), `shared/src/brands`, `app/shared/domain`, `database/ids.ts`) створюють брендоване значення саме через `as Brand`.

Порушення, які були на момент увімкнення, записано у [`eslint-suppressions.json`](https://github.com/Blazheiko/vibe-template/blob/main/eslint-suppressions.json) — це власний файл пригнічень ESLint (з 9.24), кількість на файл. Його читає кожен запуск `eslint` з кореня, тож окремого проходу немає: перевірка йде всередині `pnpm lint` (`make check`, check-fast). Вона падає в трьох випадках:

- нове порушення у файлі, якого немає в списку: ESLint показує його як звичайну помилку;
- кількість у файлі зросла: ESLint показує всі порушення цього правила у файлі;
- запис застарів (порушень поменшало або не лишилося): ESLint завершується з кодом 2 і повідомленням `There are suppressions left that do not occur anymore`.

ESLint не бачить запису для файлу, якого вже немає або який він ігнорує, і прийняв би будь-яке правило. Це перевіряє `scripts/eslint-guard.test.mjs`: у файлі лише `no-unsafe-type-assertion`, кожен шлях існує й лінтиться, кожна кількість не менша за 1. Prettier файл пропускає (`.prettierignore`): ESLint пише його з відступом у два пробіли.

Як зменшувати:

1. Прибрати приведення: дані ззовні (рядок БД, JSON з Redis, відповідь Lua-скрипту чи стороннього API) розбирати ArkType-схемою (`schema(value)` з перевіркою `instanceof type.errors` або `schema.assert(value)`), решту виправити типами.
2. Якщо приведення обґрунтоване, лишити його з `// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- <причина>`. Директива без причини після `--` — помилка правила `local/disable-reason` ([`scripts/eslint-rules/disable-reason.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/eslint-rules/disable-reason.mjs)), яку редактор показує одразу. Голий блок `/* eslint-disable */` вимкнув би й це правило, тому гарантію дає окрема перевірка (див. нижче).
3. Оновити лічильник: `pnpm exec eslint . --prune-suppressions` (під час повного прогону), перевірити `git diff eslint-suppressions.json` і закомітити разом зі зміною коду. Стара кількість, яку не зменшили, валить `pnpm lint`.

Нові записи не додаються: `--suppress-all` і `--suppress-rule` потрібні були лише один раз. Редактор не читає файл пригнічень, тож у файлах зі списку він показує ці порушення як помилки.

### Директиви вимкнення

Кожна `eslint-disable`, `eslint-disable-line` і `eslint-disable-next-line` називає свої правила й пояснює причину після `--`: `// eslint-disable-next-line no-control-regex -- HTAB is allowed in a header value`. Директива без списку правил (вимикає всі правила, зокрема `local/disable-reason`) і вбудований конфіг (`/* eslint no-console: off */`) заборонені; правила задаються в `eslint.config.ts`. `eslint-enable` причини не потребує. Перевірка живе в [`scripts/eslint-guard.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/eslint-guard.test.mjs) (`pnpm test:scripts`, частина `make check`) і не залежить від обробки директив самим ESLint: вона бере файли, які лінтить `eslint .` (`git ls-files` без того, що ігнорують конфіги ESLint), читає їхні коментарі парсером TypeScript (у `.vue` — блоки `<script>` і HTML-коментарі шаблону) і називає файл і рядок кожного порушення.

## Prettier

- Один кореневий [`.prettierrc.json`](https://github.com/Blazheiko/vibe-template/blob/main/.prettierrc.json) для всіх пакетів: `tabWidth: 4`, `singleQuote: true`, `semi: false`, `printWidth: 100` — стиль з `AGENTS.md`. Пакетних конфігів немає.
- [`.prettierignore`](https://github.com/Blazheiko/vibe-template/blob/main/.prettierignore): `node_modules`, `dist`, `coverage`, звіти Playwright, міграції Drizzle, кеш і dist VitePress, `pnpm-lock.yaml`, `graphify-out`.
- Кореневі `pnpm format` / `pnpm format:check` обробляють `**/*.{ts,tsx,js,mjs,vue,json,md,css}` — зокрема `.vue` frontend, `.js`/`.mjs` скриптів документації й тестів shared, CSS; CI перевіряє все це через `format:check`. Пакетний `format` у frontend форматує лише `src/`: для всього репозиторію запускайте кореневий `pnpm format`.
- Коміти масового форматування записано в [`.git-blame-ignore-revs`](https://github.com/Blazheiko/vibe-template/blob/main/.git-blame-ignore-revs). Щоб `git blame` його пропускав: `git config blame.ignoreRevsFile .git-blame-ignore-revs`.

## Drizzle

`drizzle-orm` і `drizzle-kit` закріплено на release candidate `1.0.0-rc.5`, бо стабільного 1.0 ще немає. Оновлюють їх разом, на одну й ту саму точну версію, а після виходу `1.0.0` переходять на неї. Relations описано через Relational Queries v2 (`defineRelations` у [`relations.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/relations.ts)). Міграції зберігаються у форматі 1.0 «папка на міграцію». Детальніше в розділі [База даних](/backend/database).

## Тести й документація

- Vitest використовується для unit-тестів бекенду і фронтенду, Playwright для e2e фронтенду (`pnpm --filter frontend test:e2e`). Пакет `shared` тестується вбудованим runner Node після збірки. Див. [Тестування](/backend/testing).
- Цей сайт збирається VitePress `1.6.4` з плагіном `vitepress-plugin-mermaid`. Команди `docs:*` описано в розділі [Скрипти](/reference/scripts).

---
sidebar:
    group: guide
    order: 20
---

# Процес роботи

Цей розділ описує, як у репозиторії організовано роботу людей і агентів: як обрати фічу, де зберігається її стан, коли вона вважається завершеною і що оновити в документації. Правила взято з [`AGENTS.md`](https://github.com/Blazheiko/vibe-template/blob/main/AGENTS.md) і [`docs/agents/`](https://github.com/Blazheiko/vibe-template/tree/main/docs/agents).

::: info Шукаєте, як зробити з шаблону свій продукт?
Ця сторінка описує процес роботи в репозиторії шаблону. Як перейменувати шаблон, змінити інтерфейс і обрати інтеграції для власного проєкту, описано в розділі [Свій проєкт на шаблоні](/guide/your-project).
:::

## Два режими

За замовчуванням репозиторій працює в **solo mode**: один owner веде одну фічу за раз, і один PR несе всю фічу: її рядок у `feature_list.json`, код і докази. Правила для агентів — у [`docs/agents/workflow.md`](https://github.com/Blazheiko/vibe-template/blob/main/docs/agents/workflow.md). Коли паралельно працюють кілька owner'ів, репозиторій переходить у **team mode** ([`docs/agents/team-mode.md`](https://github.com/Blazheiko/vibe-template/blob/main/docs/agents/team-mode.md)): кожна зміна статусу — окремий PR у `dev`, гілки фіч не чіпають реєстр, а фічу закриває окремий PR «Mark feat-XXX done». Режим вказано на початку `AGENTS.md`.

## Старт сесії

Це стосується **реалізаційних** сесій. Аналіз, код-рев'ю і питання лише читають: вони не обирають фічу, не змінюють статус і не роблять комітів. Фічу `not-started` ніколи не починають з власної ініціативи.

1. Перевірити робоче дерево: `git branch --show-current` і `git status`. Не відкидати, не ховати в stash і не перезаписувати чужі зміни; якщо дерево брудне чужою роботою або треба перемкнути гілку, використати окремий `git worktree`.
2. Прочитати [`feature_list.json`](https://github.com/Blazheiko/vibe-template/blob/main/feature_list.json) з `origin/dev` (`git fetch`, потім `git show origin/dev:feature_list.json`) і відкриті PR (`gh pr list --base dev`): у solo mode рядок фічі в роботі до merge є лише на її гілці. Знайти фічу, що відповідає запиту і чий `owner` — ви:
    - відкритий PR або гілка з вашою фічею: продовжити там;
    - `not-started`: почати лише тоді, коли запит про неї і її `dependencies` мають `done`;
    - `blocked`: прочитати причину в `progress.md` на гілці й повідомити, продовжити, коли її усунуто;
    - відповідної фічі немає: не розширювати обсяг; робота, про яку просить запит, стає новою фічею (наступний вільний id).
3. Почати фічу: гілка від `origin/dev` (назва з `branch`), перший коміт якої ставить рядку `in_progress` (або додає його) і створює `feature-state/<feat-id>/progress.md`.
4. Під час продовження прочитати `progress.md` (стан, блокери, «Notes for Next Session») і `session-handoff.md`, якщо він є.
5. Запустити [`./init.sh`](https://github.com/Blazheiko/vibe-template/blob/main/init.sh). Це обгортка над `make init`: `pnpm install`, збірка `shared`, `make check` (`verify-makefile`, `verify-compose`, `verify-modules`, `verify-skills`, `format:check`, `typecheck`, `lint`, `check-bundle-graph`, `check-cold-start`, `check-i18n`, `check-migration-drift`, `test` — ті самі кроки, що CI-джоба `quality` на релізному PR у `main`) і `pnpm build`. Він зупиняється на першій помилці. Якщо він падає, записати збій (команду й вивід) у `progress.md`; далі або виправити його, якщо запит саме про це, або зупинитися й повідомити. Не будувати фічі на червоному baseline. Решта команд: [команди make](/reference/make).
6. Кожен owner веде одну фічу за раз. Нова робота — нова фіча, а не розширення поточної.

## `feature_list.json`

Файл містить заплановані фічі й фічі в роботі; `dev` зберігає злитий стан. Його блок `schema` задає поля і допустимі статуси:

| Поле           | Зміст                                                                  |
| -------------- | ---------------------------------------------------------------------- |
| `id`           | Ідентифікатор виду `feat-XXX`                                          |
| `name`         | Назва фічі                                                             |
| `description`  | Опис, часто з посиланням на план у `docs/plan/`                        |
| `owner`        | Людина або агент, відповідальні за фічу (рівно один)                   |
| `branch`       | Гілка, де живе `feature-state/<feat-id>/`                              |
| `dependencies` | Список `id`, які мають бути `done` перед стартом                       |
| `status`       | `not-started`, `in_progress`, `blocked`, `review`, `done`, `cancelled` |
| `evidence`     | PR і один рядок результатів перевірок, що підтверджують завершення     |

Рядок фічі редагує тільки її owner. План у `docs/plan/` може зареєструвати кілька фіч одразу (`not-started`) через PR у `dev`. Фіча, яку не будуватимуть, отримує `cancelled` з причиною в `evidence` і йде в архів, а не видаляється.

Реєстр містить лише відкриті фічі. Завершена або скасована фіча виходить з нього в останньому коміті свого PR: рядок переїжджає в [`docs/history/features-archive.json`](https://github.com/Blazheiko/vibe-template/blob/main/docs/history/features-archive.json) як id, назва, статус, PR і один рядок evidence; повні докази лишаються в PR. Архів також перелічує фічі, завершені до 2026-12-07, повні рядки яких — у [`feature_list.json` на тезі `history-2026-12`](https://github.com/Blazheiko/vibe-template/blob/history-2026-12/feature_list.json). Залежність задовольняє лише архівний запис зі `status: "done"` (`cancelled` — ніколи), а всі архівні id зарезервовані: новий id — наступний після найбільшого в обох файлах і у відкритих PR.

## Статуси

У solo mode статус змінюється комітом на гілці фічі, у team mode — окремим PR у `dev`. Статус `blocked` дозволений: причину записують у `progress.md` на гілці, а PR лишається відкритим як draft.

```mermaid
stateDiagram-v2
    [*] --> not_started
    not_started --> in_progress
    in_progress --> review
    in_progress --> done
    review --> done
    review --> in_progress
    in_progress --> blocked
    blocked --> in_progress
    done --> [*]
```

На діаграмі `not_started` означає `not-started` (Mermaid не дозволяє дефіс в ідентифікаторі стану). `review` використовують, коли PR хтось рев'юїть до merge; у solo mode без рев'юера фіча переходить з `in_progress` одразу в `done` в останньому коміті.

Залежності обов'язкові: фічу не можна почати, доки її `dependencies` не мають статусу `done`. Якщо треба почати раніше, виділіть залежність в окрему меншу `feat-XXX` і закрийте її першою.

## Definition of Done

Фіча завершена, коли `feature-state/<feat-id>/progress.md` фіксує в розділі **Evidence of Completion** (а опис PR повторює):

- чистий `make check` (збірка `shared`, перевірки Makefile, compose, модулів і скілів, `format:check`, `typecheck`, `lint`, граф бандла, холодний старт, `check-i18n`, дрейф міграцій, `test`);
- перевірки за обсягом зміни: `pnpm --filter frontend test:e2e` для UI, `make test-e2e-landing` для лендингу, `make test-pg` / `make test-redis` для коду бекенду з БД чи Redis, `pnpm docs:build && pnpm docs:verify` для документації;
- для PG і Redis — локальний вивід тестів із кількістю виконаних і пропущених (CI на PR у `dev` не запускається): набори пропускаються без `PG_TEST_URL` / `REDIS_TEST_URL`, тож запущений сервіс чи зелений `pnpm test` нічого не доводять;
- описано ручну перевірку golden path.

**Закриття фічі (solo mode).** Останній коміт гілки переносить рядок із `feature_list.json` в архів зі `status: "done"` і стислими `evidence` (PR, один рядок результатів перевірок) і видаляє `feature-state/<feat-id>/`; потім PR зливається в `dev` merge-комітом. Якщо PR хтось рев'юїть, то до цього коміту. У team mode те саме робить окремий PR «Mark feat-XXX done» після merge.

Команди описано в розділі [Скрипти](/reference/scripts), тести — у розділі [Тестування](/backend/testing).

## Кінець сесії

Це стосується лише реалізаційних сесій і лише власних змін у межах активної фічі. Закомітити й запушити гілку фічі з оновленим `progress.md` (поточний стан, змінені файли, наступний крок). Якщо робота не завершена, заповнити `session-handoff.md`, щоб наступна сесія почалася без втрат. Сесії аналізу й рев'ю комітів не роблять. Якщо push недоступний, лишити коміт локально й повідомити причину.

## Гілки, коміти, PR

- `dev` — інтеграційна гілка. Гілки фіч створюються від `origin/dev`, їхні PR (а в team mode і PR реєстру) спрямовані в `dev` (`gh pr create --base dev`) і зливаються merge-комітом.
- GitHub Actions на PR у `dev` не запускаються: тригери `pull_request` воркфлоу обмежено гілкою `main`. PR у `dev` зливається лише за локальними доказами.
- `main` отримує лише релізи: PR `dev` → `main` проганяє повний CI (`quality` і `e2e` обов'язкові, `pg-tests`, `redis-tests`, `e2e-extra`, `docker-images`, `docs` — за шляхами) і зливається merge-комітом, коли всі перевірки зелені. Збій виправляється гілкою в `dev`, а не комітом у `main`. Після релізу `dev` вирівнюється з `main` (`git merge --ff-only origin/main`).
- PR, злитий у `main` напряму (оновлення Dependabot), одразу зливається назад у `dev`.
- Гілка фічі вказана в `branch`, зазвичай з id фічі: `chore/feat-360-dev-commands`, `feat/…`, `fix/…`.
- Коміти пишуться коротко, із наміром на першому місці. Корисні трейлери: `Tested: pnpm test` або `Not-tested: requires production credentials`.
- PR описує зміну, виконану перевірку, пов'язані issue, а для видимих змін фронтенду додає скриншоти або запис екрана.

## Документація

Сайт у `documentation/` публікується на GitHub Pages з `main` через [`.github/workflows/docs.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/docs.yml).

- Якщо змінюється публічна поведінка бекенду (маршрут, змінна оточення, middleware, міграція або схема БД), відповідну сторінку в `documentation/backend/` оновлюють у тому ж PR. Наприклад: [Маршрутизація](/backend/routing), [Конфігурація](/backend/configuration), [База даних](/backend/database).
- Сторінки пишуться з коду, з посиланнями на джерела на GitHub. Те, що ще не реалізовано, позначають `::: warning План`. Для секретів використовують плейсхолдери.
- Сайт двомовний: українська сторінка `documentation/<path>.md` і англійська `documentation/en/<path>.md` змінюються в одному PR. Нова сторінка — це один файл на локаль: її frontmatter задає місце в sidebar (`sidebar:` з `group`, `order` і необов'язковим `label`, інакше береться заголовок сторінки; групи — у [`documentation/.vitepress/config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/.vitepress/config.ts), збирач — у [`sidebar.ts`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/.vitepress/sidebar.ts)). [`docs:verify`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/scripts/verify-dist.mjs) перевіряє кожну статтю без списку сторінок: вона зібрана, починається із заголовка свого джерела, має достатньо тексту, запис `sidebar` (або `sidebar: false`) і двійника в іншій локалі. Правило двійників — налаштування `TWINS`: `error` у шаблоні; застосунок може поставити `warn` або `off` для сайту однією мовою.
- Якщо сторінка використовує `<!--@include-->`, шлях до джерела має бути в `paths` у `docs.yml`.
- Перед merge запускають `pnpm docs:build && pnpm docs:verify`.

### Перевірка змісту

`pnpm docs:verify` спершу запускає [`verify-content.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/scripts/verify-content.mjs) (правила — у [`verify/content.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/scripts/verify/content.mjs)). Він читає Markdown-джерела обох локалей без збірки й падає з рядком `файл:рядок — що не так`, якщо сторінка називає те, чого немає в репозиторії:

- `make <ціль>` (у бектиках або в shell-блоці), якої немає в кореневому `Makefile`;
- `pnpm <скрипт>`, `pnpm run <скрипт>`, `pnpm --filter <пакет> <скрипт>`, якого немає в потрібному `package.json`. Власні команди pnpm (`install`, `exec`, `dlx`…) — не скрипти. Голий `pnpm <скрипт>`, якого немає в корені, проходить, якщо він є в одному з пакетів workspace: сторінки показують і команди, що виконуються в каталозі пакета (у контейнері робочий каталог — `packages/backend`);
- шлях у бектиках із `/` і розширенням `.ts`, `.mjs`, `.js`, `.json`, `.yml`, `.yaml`, `.sh`, `.vue`, `.md` або `.sql`. Його шукають від кореня, від коренів пакетів (`packages/backend/src/`, `packages/frontend/src/`, `packages/shared/src/`…), через аліаси (`#app/`, `@/`) і як кінець шляху в репозиторії (`features/auth/routes.ts`);
- такий самий шлях усередині блоку коду: у коментарі на першому рядку блоку (`// app/features/auth/routes.ts`), у його заголовку (` ```ts [file.ts] `), у слові shell-блоку, а також імпорт (`from '#app/…'`, `import('…')`). Специфікатор імпорту на `.js` відповідає своєму джерелу `.ts` або оголошенням `.d.ts`;
- імпорт підшляху пакета workspace (`shared/schemas`, `shared/features/<name>/contract`), якого немає серед ключів `exports` пакета (з wildcard-ключами включно) або чий файл умови `shared-source` (інакше `import`) не існує. Пакети npm (`vue`, `@vue/shared`) і відносні імпорти (`./x.ts`) не перевіряються;
- директива `<!--@include-->`, чий файл не існує або, із суфіксом `#регіон`, не містить маркерів `#region` / `#endregion` цього регіону (без них VitePress мовчки підключає весь файл);
- GitHub-посилання `…/blob/main/<шлях>` або `…/tree/main/<шлях>` на шлях, якого немає.

Не перевіряються: плейсхолдери (`<name>`, `…`, `*`, `{id}`, `NAME`, `XXX`), результат збірки (`dist/`), вміст блоків `::: warning План` і файли, які створює читач навчальної сторінки: їх перелічено в `TUTORIAL_PATHS` із причиною для кожного. Сторінка з відомою тимчасовою розбіжністю потрапляє в `SKIPPED_PAGES` з причиною і виходить звідти разом із виправленням. Тести на кожен вид помилки — [`content.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/scripts/verify/content.test.mjs) (`pnpm --filter documentation test`, частина `make check`).

### Зрозуміло початківцю

Правила для сторінок маршруту «Перший день» (`group: first-day`) і вступних абзаців решти сторінок:

1. **Термін пояснюється при першій появі** короткою вставкою і посиланням на [глосарій](/reference/glossary): «throttling (обмеження кількості спроб)».
2. **Спочатку навіщо, потім як.** Сторінка починається з 2–3 речень: яку задачу вона розв'язує і коли знадобиться. Внутрішні деталі (ключі Redis, порядок middleware) — нижче, під окремим заголовком.
3. **Кожен крок перевіряється.** Після команди — що має з'явитися (рядок логу, відповідь `curl`, сторінка), а типова помилка — рядком у таблиці «якщо не так». Рядок логу чи вивід звіряють із кодом, що його друкує.
4. **Приклади компілюються як є.** Реальний код підключається через директиву `<!--@include-->` з суфіксом `#<назва>` і маркерами `// #region <назва>` / `// #endregion <назва>` у джерелі, а не копіюється. Джерело має бути в базовому профілі (файли модуля зникають у проєкті `base`) і в `paths` `docs.yml`; частковому include потрібен запис у `INCLUDE_MARKERS` у `verify-dist.mjs` (заголовок над прикладом і один токен коду). Навчальний код, якого немає в репозиторії, лишається текстом, але кожен імпорт і виклик у ньому існує.
5. **Модульність видно одразу.** Те, чого немає в профілі `base`, позначено блоком `::: info Модуль`; вступні сторінки не обіцяють модульних можливостей як базових.
6. **Без історії розробки.** Номери фіч, «раніше було», «виправлення ще не у вашій версії» не потрапляють у публічні сторінки.
7. **Короткі абзаци й прямі речення.** Один абзац — одна думка; списки замість довгих переліків через кому.

## Беклог наступних фіч

Окремого файлу-беклогу немає. Проблему в коді, знайдену під час роботи (зокрема під час написання документації), оформлюють як нову фічу: рядок `not-started` у `feature_list.json` через PR у `dev`, а більшу роботу — планом у [`docs/plan/`](https://github.com/Blazheiko/vibe-template/tree/main/docs/plan), чиї кроки реєструються фічами. Як вести реєстр — [`docs/agents/issue-tracker.md`](https://github.com/Blazheiko/vibe-template/blob/main/docs/agents/issue-tracker.md).

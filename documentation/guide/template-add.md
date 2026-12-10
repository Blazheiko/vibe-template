---
sidebar:
    group: first-day
    order: 75
    label: '8. Додати модуль: template:add'
---

# Додати модуль: `pnpm template:add`

`pnpm template:add <module…>` додає модулі шаблону в проєкт, створений [`make new-project`](/guide/new-project), наприклад `ai` і `support` у проєкт із `PROFILE=base`. Команда змінює лише файли: код модуля і його реєстрації, нову міграцію, env-файли й `.template.json`. БД змінюють потім `db:migrate` і `db:seed`. Код: [`scripts/template-add.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/template-add.mjs).

```bash
pnpm template:add ai support
pnpm template:add ai support --from ../vibe-template   # локальний checkout шаблону
make template-add ARGS="ai support"                     # те саме через make
```

| Опція               | Що робить                                                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<module…>`         | модулі, які додати, у будь-якому порядку (ті, яких модуль потребує, ідуть першими). Модуль, що потребує іншого, вимагає, щоб той уже був встановлений або додавався тією ж командою |
| `--from <checkout>` | бере шаблон із локального Git checkout, у якому є коміт із `.template.json`; без опції коміт завантажується з `template.repository` (`git fetch --depth 1`)                         |
| `--root <project>`  | проєкт, який змінити; без опції — проєкт, якому належить скрипт                                                                                                                     |

## Звідки береться модуль

Лише з `.template.json` проєкту ([його формат](/guide/new-project#template-json)):

- **версія шаблону**: `template.repository`, `template.commit` і `template.tree`. Модуль береться з цього коміту, і лише тоді, коли його дерево — `template.tree`, дерево копії, з якої зроблено проєкт: коміт іншої ревізії команда відмовляє до будь-яких змін. Запис без `template.tree` теж відмовляється: додайте його (`git rev-parse <template.commit>^{tree}` у checkout шаблону). Саме цей коміт, а не поточний `dev` шаблону, пасує до коду, з якого зроблено проєкт. Шаблон розпаковується в тимчасову теку й перейменовується на проєкт за правилом `new-project` (`project.name`, `project.repository`);
- **уже встановлені модулі**: `modules`. Файл профілів шаблону команда не читає;
- **де живе БД**: `postgres`, `compose` або `external` (нижче).

## Перевірки до будь-якого запису

Будь-яка невідповідність зупиняє команду, і нічого не змінюється: ні дерево, ні `.template.json`.

1. Назви модулів: шаблон на цьому коміті їх знає, вони ще не встановлені.
2. `requires`: `template:add support` окремо зупиняється з `support requires ai: add ai first, or together (add ai support)`.
3. Слоти (`// @module-imports`, `// @module-slot <name>`) на місці, рівно по одному, і ще не містять рядків модуля; файли модуля в проєкті не зайняті; правки базового тексту (pgvector на лендингу, README) знаходять свій текст рівно один раз.
4. **Дрейф міграцій**: drizzle-kit генерує в копію міграцій, як у [`gen:resource`](/backend/gen-resource). Drizzle-схема проєкту має збігатися з його міграціями, інакше нова міграція захопила б зміни, що не належать модулю.
5. **pgvector зовнішньої БД** (`postgres: external`, модуль з `infrastructure.postgres: "pgvector"`, тобто `support`): команда підключається до БД із `packages/backend/.env` (`PGSQL_*`; змінні середовища мають пріоритет) і визначає випадок матриці, так само як власний SQL модуля в `db:migrate`:

| Випадок                                                                   | Що робить команда                                                           |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1. `vector` немає в `pg_available_extensions` (на сервері немає pgvector) | зупиняється: встановіть pgvector на сервер (керований сервіс: увімкніть)    |
| 2. доступне, не встановлене в БД, і роль не має права його встановити     | зупиняється: попросіть адміністратора БД виконати `CREATE EXTENSION vector` |
| 3. встановлене в БД або роль може його встановити                         | продовжує; `db:migrate` встановить його, якщо його ще немає                 |

Чи може роль встановити розширення, перевіряється спробою, а не здогадом: `CREATE EXTENSION vector` у транзакції, яку відкочено, тож БД лишається як була. Для `postgres: compose` цієї перевірки немає: запущений сервіс ще на старому образі (`postgres:16` без pgvector), а образ саме й змінює команда; `db:migrate` перевіряє після перестворення сервісу.

## Що записується: один план

Усе йде в один план, застосований повністю або ніяк ([`scripts/change-plan.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/change-plan.mjs)): на збої посередині кожен крок відкочується; шлях, який процес не може записати (права доступу), команда відмовляє до першої зміни; якщо відкат кроку все ж не вдається, решта кроків однаково відкочується, а помилка перелічує кожен невдалий, щоб відновити вручну (`git status`, `git checkout`, `git clean`).

- файли модуля, його рядки в слотах і правки базового тексту ([Маніфести модулів](/backend/modules)), а також його маніфест `modules/<name>/module.json`, чиє `migrations` називає нову міграцію;
- **нова міграція на кожен модуль**, у кінці ланцюжка, з поточною позначкою часу: drizzle-kit генерує її зі схеми модуля (`database/modules/<name>.ts`) у тимчасовій копії проєкту, а власний SQL модуля (`sql` маніфесту: для `support` — перевірка pgvector і `CREATE EXTENSION IF NOT EXISTS vector`) іде в ній першим. Міграції шаблону не копіюються (їхні позначки часу старші за останню міграцію проєкту), наявні міграції не змінюються;
- залежності пакетів модуля (версія шаблону) і скрипти в їхньому `package.json`;
- змінні модуля в їхньому файлі-прикладі (`packages/backend/.env.optional.example`): на тих самих місцях, що в шаблоні, коли файл такий, яким його лишив `new-project`, інакше — в кінці файлу;
- `POSTGRES_IMAGE` у `packages/backend/.env.example` за модулями, встановленими після команди: `pgvector/pgvector:1.0.0-pg16-trixie` із `support`;
- `packages/backend/.env`, якщо він є: лише `POSTGRES_IMAGE` (для `postgres: compose`) і змінні модуля, що належать `.env.example`; решта значень лишається;
- `.template.json`: до `modules` додаються нові модулі; `profile` лишається початковим складом.

Записані текстові файли форматуються Prettier проєкту. Проєкт із `base` плюс `template:add ai support oauth pwa push sentry themes` (усі модулі `full`) має ті самі файли, що й проєкт із `full`, крім назв міграцій модулів (тест у [`scripts/template-add.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/template-add.test.mjs), він лишається в шаблоні).

## Після команди

Команда друкує кроки за `postgres`:

```bash
# postgres: compose
pnpm install          # залежності модулів
docker pull pgvector/pgvector:1.0.0-pg16-trixie   # застарілий локальний образ дає collation mismatch
make services-up      # перестворює PostgreSQL на новому POSTGRES_IMAGE, той самий том даних
make db-migrate       # міграції модулів
make db-seed          # початкові дані модуля (промпти підтримки); повторно — без дублікатів

# postgres: external — образ і сервіс команда не змінює
pnpm install
make db-migrate
make db-seed
```

`pgvector/pgvector:1.0.0-pg16-trixie` відкриває том даних `postgres:16` (та сама major-версія), тож користувачі й демо-адмін лишаються. Керованій БД (Dokploy, хмарний сервіс) потрібен pgvector на сервері до `support`: перевірка вище зупиняє команду, доки його немає. Сід модуля ідемпотентний (промпти вставляються з `onConflictDoNothing` за `type`).

## Приймання

Вручну, а щоночі — [`profiles.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/profiles.yml) (job `base + template:add`), на проєкті `base` на `postgres:16` з уже створеним демо-адміном: `template:add support` зупиняється на `requires`; `template:add` модулів `full`, яких немає в `base` (зараз `ai support oauth pwa push sentry themes`), змінює лише файли; сервіс перестворено на образі з `.env` з тим самим томом, демо-адмін на місці; `db:migrate`, потім `db:seed` створює промпти, а повторний `db:seed` — жодного; на старті `promptService.load()` читає промпти, маршрути модулів (`ai`, `support`, `oauth`, `push`) відповідають, а у збірці фронтенду є чанк SDK Sentry, `service-worker.js` і правила додаткових палітр. Схема цієї БД збігається зі свіжою БД проєкту `full` (таблиці, індекси, обмеження, розширення, тригери; порядок колонок і назви міграцій не порівнюються). Для `external` випадки 1 і 2 зупиняють команду без змін у дереві, випадок 3 записує, і `db:migrate` проходить.

::: warning План

- Прибрати модуль із проєкту (`template:strip`) у першому зрізі не можна: модулі прибирає лише `new-project`, для порожньої БД.
- `requires` самі не додаються: назвіть їх у команді.
  :::

---
sidebar:
    group: first-day
    order: 80
    label: '8. Новий проєкт: make new-project'
---

# Новий проєкт: `make new-project`

`make new-project` робить із шаблону ваш власний проєкт: копію в окремому каталозі з модулями вибраного профілю, перейменованим шаблоном, порожнім реєстром фіч і новими секретами. Checkout шаблону команда лише читає: `git status` у ньому чистий і після запуску, і після повторного. Код: [`scripts/new-project.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/new-project.mjs).

```bash
make new-project NAME=acme PROFILE=base
make new-project NAME=acme PROFILE=full DIR=../acme-full ARGS="--repo acme-inc/acme --git"
```

Еквівалент у pnpm: `pnpm new-project --name acme --profile base` (ті самі параметри, що нижче).

| Параметр          | Що робить                                                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `NAME`            | назва проєкту, kebab-case, до 40 символів (`acme`, `acme-shop`)                                                               |
| `PROFILE`         | `base` або `full` ([профілі](/backend/modules#профілі))                                                                       |
| `DIR`             | де створити; за замовчуванням `../<NAME>`, поруч із checkout шаблону. Каталог має бути відсутнім або порожнім і поза checkout |
| `--repo <o/name>` | (в `ARGS`) GitHub-репозиторій проєкту для посилань у документації й конфігурації; за замовчуванням `your-org/<NAME>`          |
| `--git`           | (в `ARGS`) власна Git-історія проєкту: `git init` і один коміт усього дерева                                                  |
| `--no-lockfile`   | (в `ARGS`) без `pnpm install --lockfile-only` (тоді `pnpm install` у проєкті перед першим комітом)                            |

## Що робить команда

1. **Копіює коміт, а не робоче дерево.** Проєкт — це `git archive HEAD` checkout: незакомічених змін у ньому немає (команда попереджає, коли дерево брудне). Тож коміт у `.template.json` — саме те, з чого зроблено проєкт.
2. **Застосовує профіль.** `modules/profiles.json` каже, які модулі має профіль; решту модулів прибрано ([Маніфести модулів](/backend/modules)): файли, рядки в слотах і правки базового тексту, міграції, маніфест, залежності пакетів і скрипти, змінні в `.env.optional.example`. `base` — без модулів, `full` — усі модулі шаблону (`ai`, `support`, `oauth`, `pwa`, `push`, `sentry`, `themes`).
3. **Зберігає узгоджений ланцюжок міграцій.** Папка міграції модуля зникає, а snapshot, що йшов за нею, бере її `prevIds`: snapshots зберігають різниці, тож ланцюжок без модуля — це ланцюжок решти. Таблиці модуля живуть у його власному файлі схеми (`packages/backend/src/database/modules/<name>.ts`, drizzle-kit читає його поруч зі `schema.ts`), тож перевірка migration drift у проєкті (`make check`) чиста. Базові міграції шаблону стиснуто в одну (`20261017193054_init`, feat-412, [База даних](/backend/database)), тож новий проєкт `base` має дві міграції (`…_init` і базову `…_queue_jobs`, таблиця `jobs` черги задач), а `full` — шість: ці дві й по одній на модулі `ai`, `support`, `oauth`, `push` (`pwa`, `sentry`, `themes` таблиць не мають).
4. **Ставить `POSTGRES_IMAGE`** у `packages/backend/.env.example` за модулями, що лишилися: `pgvector/pgvector:1.0.0-pg16-trixie`, коли якомусь потрібен pgvector (`support`), інакше `postgres:16`. У `base` розширення `vector` у БД немає взагалі.
5. **Лендинг** згадує pgvector лише з `support` (правка маніфесту `support` у `packages/landing/src/content/{en,uk,pl}.ts`).
6. **Перейменовує шаблон** на проєкт (правило нижче) і форматує змінені файли Prettier шаблону.
7. **Очищає реєстр** (`feature_list.json`, `docs/history/features-archive.json`) і прибирає інструменти самого шаблону: `scripts/new-project.mjs` з тестом, `scripts/modules.test.mjs`, `scripts/template-add.test.mjs`, `modules/profiles.json`, target і скрипт `new-project`, nightly-перевірку профілів (`.github/workflows/profiles.yml` і її скрипти в `.github/scripts/`).
8. **Записує `.template.json`** і `packages/backend/.env` (як `make env`: новий `APP_KEY`, `MFA_ENCRYPTION_KEYS`, ключі черги `QUEUE_PAYLOAD_KEYS` і `QUEUE_DEDUPE_KEY`, демо-акаунти, надруковані один раз; плюс `APP_NAME=<NAME>` і `REDIS_PREFIX=<NAME>:`).
9. **Оновлює `pnpm-lock.yaml`** під пакети профілю (`pnpm install --lockfile-only --prefer-offline`).
10. З `--git` комітить усе дерево (`.env` лишається поза ним: він у `.gitignore`).

## `.template.json`

```json
{
    "template": {
        "repository": "https://github.com/Blazheiko/vibe-template",
        "commit": "<sha шаблону>",
        "tree": "<sha дерева копії>",
        "tag": null
    },
    "project": {
        "name": "acme",
        "repository": "your-org/acme"
    },
    "profile": "base",
    "modules": [],
    "postgres": "compose"
}
```

`template.tree` — дерево копії, з якої зроблено проєкт (`HEAD^{tree}`): `template:add` бере модулі лише з `template.commit` із цим деревом. Після створення це єдине джерело складу проєкту: файл профілів у проєкт не копіюється. `postgres` — де живе БД: `compose` (за замовчуванням, PostgreSQL з `docker-compose.yml` на `POSTGRES_IMAGE`) або `external` (керована БД, яку ви задаєте вручну). `project` — назва й репозиторій, на які перейменовано шаблон: [`pnpm template:add`](/guide/template-add) перейменовує файли модулів, які додає, за тим самим правилом.

## Правило перейменування

Що називає шаблон і чим стає (у цьому порядку, у кожному текстовому файлі проєкту):

| У шаблоні                                                                     | У проєкті (`NAME=acme-shop`, `--repo acme/shop`) |
| ----------------------------------------------------------------------------- | ------------------------------------------------ |
| `https://github.com/Blazheiko/vibe-template`                                  | `https://github.com/acme/shop`                   |
| `https://blazheiko.github.io/vibe-template`                                   | `https://acme.github.io/shop` (документація)     |
| `/vibe-template/` (base path VitePress)                                       | `/shop/`                                         |
| `vibe-template` (пакети, compose project, образи, bucket, адреси `*.example`) | `acme-shop`                                      |
| `vibe_template` (назва БД)                                                    | `acme_shop`                                      |
| `Vibe Template` (назва продукту)                                              | `Acme Shop`                                      |
| `shortName: 'Vibe'` (назва PWA)                                               | назва продукту, до 12 символів                   |
| `APP_NAME=uwebsockets-api`                                                    | `APP_NAME=acme-shop`                             |

Винятки, залишені навмисно:

- `LICENSE`: copyright шаблону (ліцензія MIT вимагає його зберігати);
- `documentation/reference/author.md` і англійський двійник: хто зробив шаблон (атрибуція);
- `docs/`: внутрішня історія шаблону (плани, ADR) з історичними посиланнями;
- `.template.json`: звідки взявся проєкт;
- `scripts/template-project.mjs`: саме правило, яке `template:add` застосовує в проєкті.

Перевірка: `node scripts/new-project.mjs check-names --root <dir>` (команда лишається в шаблоні; запускайте з checkout шаблону) виводить кожен рядок у каталозі, де ще названо шаблон або його адреси, зокрема в зібраному (`dist/` пакетів, `documentation/.vitepress/dist`), без винятків і зібраних сторінок автора. Локальний пошуковий індекс документації теж пропущено: він повторює текст усіх сторінок, зокрема сторінок автора.

## Git-історія

Без `--git` у проєкті немає `.git`: створіть репозиторій самі. З `--git` — один коміт `Create <NAME> from <template> at <sha> (<profile>)` на `main`, і `git status` одразу чистий. Історія самого шаблону не переноситься: проєкт починається з цього коміту, а версію шаблону називає `.template.json`.

## З «Use this template» GitHub

Репозиторій шаблону може бути GitHub template repository: **Use this template** створює новий репозиторій з одним комітом із деревом шаблону (гілка за замовчуванням, `main`: останній реліз). Ця копія ще шаблон; перетворіть її на проєкт у тому ж checkout:

```bash
git clone https://github.com/<you>/<repo>.git && cd <repo>
pnpm install
make new-project NAME=<name> PROFILE=base ARGS=--in-place
pnpm install
git add --all && git commit -m "Make <name> from the template"
```

`--in-place` бере лише свіжу копію: Git checkout з одним комітом і без змін (checkout самого шаблону з його історією команда відмовляє, як і shallow clone (`git clone --depth`), чия обрізана історія теж показує один коміт: клонуйте без `--depth`). Коміт шаблону, з якого зроблено копію, вона знаходить за деревом у репозиторії шаблону (`--template-repo <url|шлях>`, за замовчуванням `https://github.com/Blazheiko/vibe-template`; бере останні 500 комітів його гілки за замовчуванням у тимчасовий репозиторій, тож історія й об'єкти checkout не змінюються) і записує в `.template.json`, тож [`pnpm template:add`](/guide/template-add) згодом отримає модулі. Без мережі або для копії старішого коміту — `--template-commit <sha>`: повний SHA з 40 символів (`git rev-parse <коміт>` у checkout шаблону), єдина форма, яку приймає `template:add`; короткий команда відмовляє до будь-яких змін. Репозиторій проєкту (`project.repository`, правило перейменування) — `origin` checkout, якщо `--repo` не називає інший. Далі все як вище, у тимчасовій теці, і результат замінює відстежувані файли checkout — усе або нічого: збій посередині повертає кожен файл ([`scripts/change-plan.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/change-plan.mjs)). Локальні файли, яких Git не відстежує, лишаються: ігноровані, як-от `node_modules`, наявний `packages/backend/.env` (лишається, нові секрети не записуються; його узгоджено з проєктом: `POSTGRES_IMAGE` стає образом профілю, значення, що досі дорівнює типовому з `.env.example` шаблону, як-от `PGSQL_DB_NAME`, бере значення проєкту, відсутні `APP_NAME` / `REDIS_PREFIX` додаються; секрети й значення, задані вручну, лишаються, а команда друкує назви змінених) і `.git`. Коли такий файл чи тека стоїть на місці файлу проєкту або шлях, який проєкт змінює, недоступний для запису, команда показує список і зупиняється до будь-яких змін. Коміт шаблону й копія мають збігатися: `.template.json` записує дерево копії, а `template:add` відмовляє `template.commit` з іншим деревом. Нічого не комітиться. Перед комітом — `pnpm install`: lockfile іде за профілем. Тест — [`scripts/new-project.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/new-project.test.mjs).

## Після створення

```bash
cd ../acme
make setup                 # інструменти, залежності, shared (.env уже є)
make services-up           # PostgreSQL (POSTGRES_IMAGE), Redis, S3, Mailpit
make db-create db-migrate
make db-seed ARGS=--demo   # демо-адмін входить з TOTP із сіду
make dev
```

Це кроки, які генератор друкує наприкінці. `make first-run` виконує їх усі, крім `make dev`, за один раз: `make setup`, `make services-up`, `make db-create`, `make db-migrate` і `make db-seed ARGS=--demo`. [Швидкий старт](/guide/getting-started) використовує саме його. Без Make дивіться [Запуск через pnpm](/guide/pnpm).

Модуль, якого немає в профілі, можна додати пізніше: [`pnpm template:add`](/guide/template-add). Далі — [Свій проєкт на шаблоні](/guide/your-project): тексти, іконки, власний домен.

::: info Примітка: AI у проєкті `base`

Банер про використання AI (`AiDisclosureBanner` у `App.vue`) і сторінка [`/ai-policy`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/views/AiPolicy.vue) лишаються в проєкті `base` свідомо: вони описують **потенційну можливість** — AI-функції, які проєкт отримає, коли додасть модулі командою [`pnpm template:add ai support`](/guide/template-add). Доки модулів `ai` і `support` немає, застосунок AI не викликає, а тексти банера й сторінки говорять про функції, яких ще немає. Якщо проєкт не планує AI, приберіть банер і сторінку або змініть їхні тексти перед публікацією ([юридичні сторінки](/guide/your-project)).
:::

::: warning План

- Частина прибраного модуля в першому зрізі лишається в базових файлах (маніфест називає її в `inBase`): контракти `shared`, дозволи й дії аудиту, тексти локалей, сторінки документації модуля.

:::

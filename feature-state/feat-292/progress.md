# feat-292 · Власний діалог встановлення для Safari, без `@khmyznikov/pwa-install`

План: [`docs/plan/feat-292-plan.md`](../../docs/plan/feat-292-plan.md). Гілка `feat/fe-safari-install-dialog`. Старт: PR #956 (merge `28e05b2d`, `feat-281` → `cancelled`).

## Стан

| Задача                  | Стан                                                                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| T0 матриця й шлюз       | готово, шлюз пройдено (рішення власника), [`docs/plan/feat-292-t0/`](../../docs/plan/feat-292-t0/README.md)                                         |
| T1 визначення платформи | готово: `utils/apple-install.ts`, unit-таблиця UA                                                                                                   |
| T2 діалог               | готово: `AppleInstallDialog.vue` (Teleport → `UiModal`), i18n en/uk/pl                                                                              |
| T3 підключення          | готово: `usePwaInstallButton`, `MenuButton.vue`, `vite.config.ts`                                                                                   |
| T4 залежність і бюджет  | готово: пакет видалено, Lit не лишився (`pnpm why lit` порожньо); бюджет 144 500 B                                                                  |
| T5 тести                | unit готово; e2e `install-app-{webkit,chromium,firefox}.spec.ts`; повний `test:e2e` і `test:visual` — див. Evidence                                 |
| T6 серії WebKit         | готово, критерій виконано (див. «T6», парні серії)                                                                                                  |
| T7 документація         | документація обох локалей, `composables/README.md`, `frontend-tasks.md` — готово; ручна перевірка на пристроях — **не зроблено** (потрібен власник) |
| T8 завершення           | PR реалізації #957 відкрито; `review` — після ручної перевірки T7                                                                                   |

## T0 (підсумок, повна таблиця — `docs/plan/feat-292-t0/README.md`)

| Клітинка          | `main` як є                       | без імпорту                |
| ----------------- | --------------------------------- | -------------------------- |
| macOS S1 / S3     | 30 / 30 `self-open`               | 30 / 30 `ok`               |
| Linux S1 матриця  | 30 `self-open`                    | 29 `ok` + 1 `thread-block` |
| Linux S1 повтор 1 | 30 `self-open`                    | 30 `ok`                    |
| Linux S1 повтор 2 | 29 `self-open` + 1 `thread-block` | 30 `ok`                    |
| Linux S3          | 30 `self-open`                    | 30 `ok`                    |

**Справжнє зависання на `main` як є** (повтор 2, Linux S1, підтверджене `thread-block`): окрема проблема `main`, рідкісна (1 з 90 на кожному варіанті). Пропозиція окремої фічі: «WebKit: рідкісне блокування потоку сторінки після входу» — відтворення пробою T0 (Linux Docker, S1), зняти trace/профіль у момент `thread-block`. У `feat-292` не лагодиться.

## T6 (WebKit headless, остаточний код `2b0d02e1`, 30 запусків на клітинку, `docs/plan/feat-292-t6/`)

| Платформа | S1                             | S2 (повне проходження) | S3      | Навантаження до / після            |
| --------- | ------------------------------ | ---------------------- | ------- | ---------------------------------- |
| macOS     | 30 `ok`                        | 30 / 30                | 30 `ok` | 6.6 / 9.2 / 10.4 → 2.9 / 3.5 / 5.8 |
| Linux     | 29 `ok` + **1 `thread-block`** | 30 / 30                | 30 `ok` | 2.9 / 3.5 / 5.8 → 4.7 / 4.7 / 5.2  |

Самовідкриттів 0 (діалогу без кліку немає в жодному запуску). Контрольні запуски — `docs/plan/feat-292-t6/smoke/`. S2 чергує закриття кнопкою і Escape.

Linux S1, повтори на остаточному коді (рішення власника — дограти до 90): `repeat1/` 2 `thread-block` з 30, `repeat2/` 1 з 30; разом 4 з 90 проти 1 з 90 на `main` у T0. Серії T0 йшли за навантаження 4–6, повтори T6 — до 10, тож порівняно ще й **парними серіями в одному вікні** (`paired/`, Linux S1, по черзі):

| Пара | `main` як є                           | `feat-292` | Навантаження (1/5/15 хв)                                 |
| ---- | ------------------------------------- | ---------- | -------------------------------------------------------- |
| 1    | 30 `self-open`                        | 30 `ok`    | 6.9 / 9.8 / 7.9 → 4.4 / 5.8 / 6.5                        |
| 2    | 27 `self-open` + **3 `thread-block`** | 30 `ok`    | 4.4 / 5.8 / 6.5 → 76.4 / 30.0 / 15.6 → 7.3 / 25.6 / 19.3 |

У парах `feat-292` 0 з 60, `main` 3 з 60. Усього Linux S1 (T0 + T6): `main` 4 з 150, `feat-292` 4 з 150. `thread-block` іде за навантаженням машини, а не за варіантом: **критерій T6 виконано** — без бібліотеки зависань не більше, ніж на `main`.

## Холодний старт (`check-cold-start-budget.mjs`, `VITE_SENTRY_ENABLED=false`)

| `/login`, gzip JS + CSS   | en        | uk        | pl        |
| ------------------------- | --------- | --------- | --------- |
| `main` `f63529ff`         | —         | 179.7 KiB | —         |
| гілка без діалогу (замір) | 128 598 B | 138 571 B | 137 514 B |
| гілка                     | 131 591 B | 141 564 B | 140 507 B |

Внесок діалогу 2 993 B (2.92 KiB) < 3 KiB — лишається статичним (T4). `BUDGET_BYTES` 186 500 → 144 500.

## Спостереження: паралельний WebKit під навантаженням

Перший прогін нових e2e з 3 workers: 1 падіння WebKit (кнопка меню не з'явилась, знімка сторінки немає). Мінімальна проба (`/notifications` → «Open menu», WebKit, `--repeat-each 60 --workers=3`, навантаження машини 8–17 через тести іншого проєкту): гілка 10 і 25 падінь із 60, `main` з бібліотекою 10 і 32 — однаково, тобто середовище, а не зміна. Послідовно (`--workers=1`, як у CI) `install-app-webkit.spec.ts` × 10 — 60/60.

## Evidence of Completion

- `./init.sh` (install, `make check`, build) — exit 0: frontend 1138, backend 3989, api-playground 115, landing 103; `/login` 138.2 KB (uk) з 141.1.
- після рев'ю (role="list", відступи статусу, симетрична умова в `installApp`, Mac з 1–2 точками дотику, `navigator.clipboard` відсутній): `make check` exit 0 — frontend 1142, backend 3989; `/login` 138.6 KB (uk) з 141.1; `install-app-*` e2e 9/9.
- нові unit: `apple-install.spec.ts`, `AppleInstallDialog.spec.ts`, `usePwaInstallButton.spec.ts` — 38; `cold-start-budget.spec.mjs` — 8.
- e2e (mock) `install-app-*` — 9/9 (WebKit desktop й iPhone, Chromium desktop і Pixel 7, Firefox).
- `CI=1 pnpm --filter frontend test:e2e` (усі проєкти, workers 1) — 165 passed, 0 flaky.
- `test:visual` — 28/28 збігаються з еталонами, знятими свіжими на `main` `28e05b2d` (`--update-snapshots`); з однаковим `packages/frontend/.env` (`VITE_AUTH_PHONE_ENABLED=true`) в обох checkout.
- `pnpm docs:build && pnpm docs:verify` — `verify-dist: all checks passed`.
- T6: самовідкриттів 0 з 270; S2 30/30 на macOS і Linux; Linux S1 у парних серіях `main` 3/60, `feat-292` 0/60 (див. «T6»).
- Ручна перевірка golden path на пристроях (T7) — **ще не зроблено**, потрібна до `review`.

## Notes for Next Session

- T7: ручна перевірка на пристроях і назви пунктів меню Safari в uk/pl (зараз — за найімовірнішою локалізацією Apple, звірити).

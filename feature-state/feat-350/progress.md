# feat-350: the page scrolls in the window, a sticky header

Owner: Blazheiko. Branch: `refactor/feat-350-window-scroll`. Registry: #1125.
Plan: `docs/plan/window-scroll-plan.md`; task list: `docs/plan/window-scroll-tasks.md`.

## Current state

T0–T9 done (three-engine e2e projects; `findHashTarget`; `scroll-restore.ts`; CSS switched to the
window; the router wired to `scroll-restore.ts`, `main-scroll.ts` deleted, the scroll e2e on the
window and green in three engines; the account navigation pinned under the header, the staff MFA
refusal goes to `/account?reason=…#security`; modals teleported to `<body>` and locking the
window; print: the header and banners hidden, ownScroll and the admin area lifted for print).
T9: the e2e scroll fixture `/__e2e/scroll` (mock build only) and `query-scroll.spec.ts`; Back with late data, reload and the window scrollbar measured per engine.
T10: `e2e-visual` compared with the T0 baselines, 8 of 64 differ only because the full-page
screenshot now captures the whole document; those baselines updated, 64 passed.
T11: the «Прокрутка» / «Scrolling» section of the frontend docs (both locales), comments, the UI
README, plan notes.
T12: checks done (see Evidence of Completion). The Back drift on `/account` found in T12 is
fixed (owner decision 2026-12-05, fix-up below). The two Firefox e2e flakes are fixed in the
tests (stabilization below). The fragment drift found in the stabilization is fixed in
`scroll-restore.ts` (owner decision 2026-12-06: the fragment target is held, below). Pending:
physical iPhone (owner), the implementation PR and the `review` coordination PR.

| Task | Status                                             |
| ---- | -------------------------------------------------- |
| T0   | done                                               |
| T1   | done                                               |
| T2   | done                                               |
| T3   | done                                               |
| T4   | done                                               |
| T5   | done                                               |
| T6   | done                                               |
| T7   | done                                               |
| T8   | done                                               |
| T9   | done                                               |
| T10  | done                                               |
| T11  | done                                               |
| T12  | checks done; Back drift fixed; pending: iPhone, PR |

## Environment

- Machine: Apple M1 Pro, MacBookPro18,1, macOS 27.2.1. Playwright 1.64.1.
- **Local Playwright-Firefox does not start** on this machine: `browserType.launch` → Firefox exits
  with `Could not find profile folder` (firefox-1555 and firefox-1543, also when run directly with an
  existing `-profile` dir, also outside the sandbox; `playwright install --force firefox` did not
  help). Decision (owner, 2026-12-05): the Firefox runs (`mock-firefox`) go through the official
  Linux image `mcr.microsoft.com/playwright:v1.64.1-noble` in Docker; chromium (`mock`) and WebKit
  (`mock-webkit`) run locally. Runner (local helper, not in the repo): the repo is mounted read-only
  and rsynced into a container volume without `node_modules`/`dist`, Node 24.22.2 + pnpm 9.15.0,
  `pnpm install --frozen-lockfile`, `shared` built, then `playwright test --reporter=line <args>`.
  Use `--project=<name>` (with `=`; a bare `--project` swallows the file arguments).
  Check: `install-app-firefox.spec.ts` (needs Firefox) and `page-scroll.spec.ts` in `mock` in the
  container — 17 passed (33 s).

## Baseline (dev @ 9a197809, 2026-12-05)

- `./init.sh`: first run red on one backend test,
  `upload-limits.transport.spec.ts` › "does not buffer 20 parallel 50 MiB uploads" (load average 15
  at the time); the file alone 3/3 green; second `./init.sh` green (3 min 06 s): backend 4140,
  frontend 1882, landing 103, api-playground 129. Timing-sensitive under load, unrelated to the
  frontend.
- `pnpm --filter frontend test`: 133 files, 1882 tests.
- `pnpm --filter frontend test:e2e` (local, 1 min 17 s wall): 270 passed, 4 failed — all four are
  the Firefox launch failure above (`[firefox]` mobile-layout ×2, vue.spec, `[mock]`
  install-app-firefox). Tests per project (`--list`): chromium 3, firefox 3, webkit 3,
  Mobile Safari 3, mock 253 (38 files), sentry 9.
- Scroll scenarios in `mock` (`--list`): page-scroll 16, app-header 28, account-layout 7,
  admin-tables 5, admin-staff-mfa 3.
- `e2e-visual` baselines: `pnpm --filter frontend test:visual --update-snapshots` on 9a197809, 64
  snapshots, 64 passed (1 min 17 s), this machine.

## Findings to keep (engines, reload, anchoring)

- T1, projects `mock-firefox` / `mock-webkit` (`SCROLL_SPECS` in `playwright.config.ts`, same
  webServer, port 4174 and `dist-e2e-mock` as `mock`). `--list`: 59 tests each (page-scroll 16,
  app-header 28, account-layout 7, admin-tables 5, admin-staff-mfa 3); `mock` unchanged, 253
  tests in 38 files.
- Existing scroll specs before any scroll change (still `.app-main`):
    - `mock-webkit` (local): 59 passed, 0 failed.
    - `mock-firefox` (Docker): 58 passed, 1 failed: page-scroll › "`.app-main` scrolls, "show
      more" is reachable…": `toBeInViewport` of `notifications-more` after one
      `mouse.wheel(0, 5000)`. **Engine, not `.app-main`:** Firefox moves `.app-main` only ~577 px
      per wheel event whatever the delta, and scrolls smoothly (`scrollTop` 1161 → 1161 right
      after the event, 1738 after 1.5 s; max 2241). Fix in the test: wheel inside
      `expect(...).toPass()` until the button is in the viewport (no `skip`).
    - After the fix: `mock-firefox` 59 passed (Docker); `mock` + `mock-webkit` 118 passed
      (local).
    - No failures caused by `.app-main` itself: the specs still assert `.app-main` scrolling;
      they are switched to the window in T5.
- T2 (`findHashTarget`, Р5): the id is `route.hash.slice(1)` (vue-router decodes the fragment
  once) and is looked up with `getElementById`, no selector, no second decode. `scrollToHash` takes
  the id or the hash (strips `#`). Callers: `router/index.ts` passes `to.hash.slice(1)` through
  the `createMainScroll` binding (`main-scroll.ts` still hands over the hash until T5);
  `UserAccount.vue` `goToSection` compares and passes `route.hash.slice(1)`. Stubs with only
  `querySelector` in `main-scroll.spec.ts` switched to `getElementById`.
    - Red first: `scroll-to-hash.spec.ts` 8 failed / 4 passed; green 12/12.
    - `pnpm --filter frontend test -- scroll-to-hash main-scroll`: 2 files, 33 passed.
    - `pnpm --filter frontend test`: 133 files, 1891 passed (baseline 1882 + 9 new).
    - `pnpm --filter frontend typecheck` clean; eslint and prettier clean on changed files.
    - e2e `mock`: `page-scroll.spec.ts` 16 passed (incl. `/account#sessions`);
      `account-layout.spec.ts` 7 passed (section links, `UserAccount.vue` changed).
- T3 (`src/router/scroll-restore.ts`, Р4/Р5; not wired anywhere until T5).
  `createScrollRestore({ win, doc, watchContent, scrollRange?, waitMs? })` →
  `{ behavior, cancel, listenUserIntent }`; `behavior` is assignable to `RouterScrollBehavior`
  (checked in the spec) and returns a position, `false`, or a promise while it waits. Also
  exported: `watchContentOf(app, callback)`, `SCROLL_RESTORE_WAIT_MS` (3000).
    - Rules in Р4 order: `ownScroll` → `false`; `savedPosition` → wait for the position; same path
      and hash → `false`; hash → wait for the element (`top` in the document minus its
      `scroll-margin-top`); else `{ top: 0 }`. Rule 3 skips the first navigation (`from` is
      `START_LOCATION`, whose path is `/` too), otherwise a first load of `/` would get `false`.
    - Deviations from the task text, on purpose: (1) the generation counter of `main-scroll.ts` is
      replaced by one pending-wait handle: `cancel()` (and the next `behavior` call) settles the
      old promise with `false` and removes its watcher and timer, same semantics, nothing to
      compare later. (2) `watchContentOf` calls back on every signal (mutation or resize of
      `#app` and its child roots) and does **not** compare a range itself: the position wait
      compares the document range (`scrollHeight - innerHeight`, injectable `scrollRange()`) with
      the saved `top` (+1 px for a fractional position) on each signal, and the fragment wait
      looks for its element on each signal, since an element can replace a skeleton of the same
      height without changing the range.
    - `pointerdown` counts as the scrollbar when `clientX >= documentElement.clientWidth` or
      `clientY >= documentElement.clientHeight`, whatever the target. wheel/touchstart count
      anywhere in the document (no longer only inside `.app-main`).
    - Red first: the spec failed on the missing module; then 35/35 green. Mutation check (14
      mutations of the module: each rule, the START guard, the 1 px fit, the clamp at the limit,
      scroll-margin, cancel in `behavior`, unwatch, clearTimeout, field keys, scrollbar x,
      touchstart, ResizeObserver on `#app`, MutationObserver disconnect, ownScroll): every one
      turned at least one test red.
    - Ported from `src/utils/__tests__/main-scroll.spec.ts` (`it(` → scroll-restore.spec.ts):
      "a new page starts at the top" → "a new page starts at the top"; "Back brings the position
      of that entry back" → "a page tall enough gets the position at once"; "waits for a page
      that loads its data…" → "a page that loads its data gets the position once the content has
      grown"; "stops waiting after the limit, and when another navigation comes" → "after the
      limit the position is the furthest…" + "cancel() … ends the old wait with false" + "a newer
      scrollBehavior call ends the older wait too"; "a restored position wins over the fragment"
      → "Back wins over the fragment"; "the user scrolling stops the wait for the position" →
      the `listenUserIntent` describe; "waits for the content to grow without polling…" and "a
      position reached stops watching the content" → the timer/watcher counts in those tests and
      the "with the restore" describe (real `watchContentOf`, ResizeObserver and
      MutationObserver disconnected after success, limit and cancel); "a newer navigation or the
      user scrolling cancels the wait for a fragment" (`:242`) → same name; `listenUserScroll` ×3
      → `listenUserIntent` describe (wheel/touch, keys incl. textarea and contenteditable,
      pointerdown on the window scrollbar); `watchContentOf` ×4 → `watchContentOf` describe (+
      `#app` itself observed). Not ported here: "an entry with no saved position (a reload)…"
      (reload is the router's `history.state.scroll`, T5/Р4 check), "no container yet…" (no
      container any more), `backForwardTracker` ×3 (→ T5 `scroll-integration.spec.ts`: Back
      redirected, Back cancelling a pending push). T5 completes the full table.
    - `pnpm --filter frontend test -- scroll-restore`: 1 file, 35 passed.
    - `pnpm --filter frontend test`: 134 files, 1926 passed (1891 + 35).
    - `pnpm --filter frontend typecheck` clean; eslint on `src/router/` clean (one
      `no-deprecated` disable for `scrollBehavior` in the spec's real-router test, reason
      given); prettier clean.
- T4 (CSS switch, Р1–Р3, Р8). Files: `src/styles.css`, `src/App.vue`,
  `src/components/AppHeader.vue`, `src/components/ui/UiReadingPage.vue`, `src/views/Login.vue`,
  `src/views/NotificationsView.vue`, `src/views/DashboardView.vue`.
    - `html, body`: only `width: 100%` left (dropped `height: 100dvh`, `overflow: hidden`,
      `overscroll-behavior: none` **and also `position: fixed; inset: 0`**, which the task list did
      not name but which pins the body and would keep the window from scrolling);
      `html { scrollbar-gutter: stable }`. `#app`: `min-height: 100dvh`, no overflow.
      `.app-container`: no overflow, no `min-height: 0`; `--app-header-offset` =
      `var(--header-height)`, `.app-container--no-header` (App.vue, `header === null`: `/`, `/login`)
      sets it to **`0px`, not `0`**: a unitless `0` is invalid in `calc(100dvh - …)`. `.app-main`:
      only `flex: 1`, `data-testid="app-main"` kept. `.app-header`: `position: sticky; top: 0`.
    - **Addition to the task list:** `.app-main--own-scroll` also gets `flex: none`. Without it the
      `flex: 1` of `.app-main` (basis 0%) wins over `height`, and since `#app` has only a
      min-height the container grows to its content: `/support` 1280×800 gave a 2000 px document,
      `scrollY` 1200 after `scrollTo`; `/admin/users` at 375 gave 942 px. With `flex: none` both
      are exactly the viewport.
    - No horizontal overflow seen (`scrollWidth === clientWidth` on `/account`, `/support`,
      `/admin/users`, `/terms`, `/login` at 1280 and 375, chromium and WebKit), so no
      `overflow-x: clip`.
    - `grep -rn "height: 100%" src --include='*.vue'` (incl. `min-height: 100%`), each checked:
      `App.vue:282` `.loader-container` (fixed, of the viewport) — unchanged;
      `AppHeader.vue:154` `.header-content` (of the header's fixed height) — unchanged;
      `AccountAvatarSection.vue:255`, `DashboardView.vue:156` (avatar image in a fixed box),
      `AdminKnowledgeBaseView.vue:384` (progress fill in a 10 px bar) — unchanged;
      `SupportView.vue:251` — inside `ownScroll` (now a definite height) — unchanged;
      `UiReadingPage.vue:31` → `min-height: calc(100dvh - var(--app-header-offset, 0px))` (it has
      its own `--surface-0` background, so a short page still fills the window; `/terms` does not
      scroll: document 800/800 and 667/667); `Login.vue:290` (`.login-page`, `/` and `/login`,
      centred card on `--surface-0`) → the same calc (offset 0 there; did rely on `.app-main`);
      `NotificationsView.vue:172` and `DashboardView.vue:135` `min-height: 100%` removed (no
      background, nothing aligned to the bottom, so it had no visible effect and now would resolve
      to `auto` anyway).
    - Check instead of the manual `pnpm dev` run: a throwaway spec (kept outside the repo,
      scratchpad `t4-window-check.spec.ts`; run as `e2e/mock/query-scroll.spec.ts`, a name in
      `SCROLL_SPECS` that does not exist yet, so it ran in `mock` and `mock-webkit`, then removed),
      viewports 1280×800 and 375×667: `/account` — document 2327/800 (2761/667), wheel in `toPass`
      gives `scrollY > 0`, after `scrollTo` `scrollY` 1527 (2094), the last section in the
      viewport, `.app-header` `boundingBox().y === 0` both times; `/support` (30 messages) and
      `/admin/users` (40 rows) — `scrollTo(0, 100000)` leaves `scrollY === 0`, document height
      equal to the viewport, the support input inside the viewport, `.support-messages` overflows;
      `/terms`, `/login` — document equals the viewport. Result: **20 passed** (10 × 2 engines).
      Firefox not run for this check.
    - Scroll specs after T4, `mock` + `mock-webkit` (local, 1.3 min): **94 passed, 24 failed** —
      the same 12 in each engine: page-scroll ×10 (`/account scrolls to its last section…` ×4 and
      `/account#sessions…` set or read `.app-main` `scrollTop`; the notification-history ×5 —
      "`.app-main` scrolls…", "Back from a notification…", "Back below the first page…" ×3 —
      scroll `.app-main` and the router still restores `.app-main` through `main-scroll.ts`),
      app-header › "Back (Р6) › /dashboard → /notifications → a notification → Back restores the
      position", account-layout › "the link of the current section scrolls to it again". Cause in
      all: `.app-main` is no longer a scroll container while the tests and the router binding
      (`main-scroll.ts`) still use it; T5 switches both to the window. `/support`, `/terms`,
      admin-tables, admin-staff-mfa and the rest stay green.
    - `make check` (alone, from the repo root): exit 0; backend 276 files / 4140 tests, frontend
      134 / 1926, landing 6 / 103, api-playground 129, shared 140 pass / 0 fail;
      `check-cold-start` `/login` 133.4 KB of 133.8 KB.
- `e2e/mock/notifications.spec.ts:176` uses the same single `mouse.wheel(0, 5000)`; it is
  chromium-only (`mock`), so it is left as is.
- T5 (router wiring, anchor offset, integration regressions, `main-scroll.ts` removed, e2e on the
  window; Р4, Р5). Files: `src/router/index.ts`, `src/router/scroll-restore.ts`, `src/App.vue`,
  `src/router/__tests__/{scroll-integration,scroll-restore}.spec.ts`, deleted
  `src/utils/main-scroll.ts` and `src/utils/__tests__/main-scroll.spec.ts`, new
  `e2e/mock/scroll-helpers.ts`, `e2e/mock/{page-scroll,app-header,account-layout,notifications,admin-tables}.spec.ts`.
    - Router: `createRouter({ history, routes, scrollBehavior: restore.behavior })` (one
      `no-deprecated` disable with the reason); `router.beforeEach(() => restore.cancel())` is the
      first global guard, before `redirectWithoutUrlToken` and the auth guard (which awaits
      `waitForApp()`); `restore.listenUserIntent()` once at creation; `watchContent` resolves
      `#app` lazily (`getElementById('app')` on each wait) and watches it with `watchContentOf`.
    - **Deviation from the task list (anchor offset), on purpose.** The checkbox asks for
      `.app-main [id] { scroll-margin-top: calc(var(--app-header-offset) + var(--space-4)) }`.
      With it the mandatory e2e "`/account#sessions` … its top not under the header" was red in
      `mock` and `mock-webkit` (section at y = −5 instead of 68): the router lands the section at
      68 px, then the section above (`SignInSecurity`) shrinks by 73 px when its data loads, and
      scroll anchoring does not hold the position. Cause, measured: the window's scrollport
      includes the strip under the sticky header, so anchor selection picks a node in the tail of
      the section above (hidden under the header), the very part that shrinks. With
      `html { scroll-padding-top: 52px }` anchoring counts the window from below the header and
      holds the section at 68 (Chromium and WebKit, measured with a throwaway spec; the
      section-at-16 variant confirmed anchoring works once the section above is out of the
      scrollport). So: `html { scroll-padding-top: var(--header-height) }`,
      `html:has(.app-container--no-header) { scroll-padding-top: 0px }` (`/`, `/login`; an engine
      without `:has()` keeps the padding there, where nothing has an anchor), and
      `.app-main [id] { scroll-margin-top: var(--space-4) }` (unchanged from before T4). The
      router's jump (`fragment()` in `scroll-restore.ts`) subtracts the document's
      `scroll-padding-top` plus the element's `scroll-margin-top`, exactly what `scrollIntoView`
      uses, so the offset is the same for the router, a repeated click and any page's
      `scrollIntoView` (it was not: before, a page's own `scrollIntoView` ignored the header).
      Red first: new unit test "the scroll-padding-top of the document (the header) is taken off
      too" failed (384 ≠ 332), then green. Plan Р5 ("одне CSS-джерело відступу") and the docs (T11)
      must describe padding (header) + margin (space-4); T6 pinned elements are unaffected
      (`top: calc(var(--app-header-offset) + var(--space-4))`).
    - Integration regressions first (`src/router/__tests__/scroll-integration.spec.ts`, real
      `createRouter` + `createWebHistory` mounted with a `RouterView` in jsdom, `scrollBehavior` =
      the scroll-restore adapter, `cancel()` the first global guard, `listenUserIntent()`,
      `watchContentOf` on a real `#app`; `history.scrollRestoration` defined as writable `'manual'`
      before `createRouter`, `scrollY`/`pageYOffset` driven by the test, `window.scrollTo` stubbed to
      move them; all removed in `afterEach`; Back/Forward await `popstate`). 6 tests, green:
      query entries 400/900 Back/Forward; Back redirected by a guard → no `savedPosition`, `{ top: 0
}`, no call for the blocked `/c`; Back while a push is held in an async guard → `/a` gets
      its saved 400, `/c` never scrolls; guard bound: a push held in a global `beforeEach` ends the
      old wait (`false`, nothing scrolls when the content grows), a push held in a component's
      `beforeRouteLeave` does **not** (the old wait still scrolls to 900 when the content grows —
      the documented Р4 bound); a wheel before the data → `false`, the position is not applied
      after the content grows. Mutation check: without the cancelling guard, without
      `listenUserIntent`, or with rules 2 and 3 swapped in `scroll-restore.ts`, exactly the
      matching test goes red.
    - Old `src/utils/__tests__/main-scroll.spec.ts` → new (every `it(`, 21):

| Old `it(` (main-scroll.spec.ts)                                                                     | New test                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| main scroll › a new page starts at the top                                                          | scroll-restore › "a new page starts at the top"                                                                                                                                                                                                    |
| main scroll › Back brings the position of that entry back                                           | scroll-restore › "a page tall enough gets the position at once"; integration › "Back and Forward between query entries…"                                                                                                                           |
| main scroll › waits for a page that loads its data before the position fits                         | scroll-restore › "a page that loads its data gets the position once the content has grown"                                                                                                                                                         |
| main scroll › stops waiting after the limit, and when another navigation comes                      | scroll-restore › "after the limit the position is the furthest…", "cancel() … ends the old wait with false", "a newer scrollBehavior call ends the older wait too"; integration › "a navigation standing in a global beforeEach ends the old wait" |
| main scroll › an entry with no saved position (a reload) starts at the top and goes to the fragment | scroll-restore › "a new path with a fragment goes to it" (no `savedPosition` + hash → the fragment). Reload itself: the router's `history.state.scroll` on the first navigation (rule 2), checked as an e2e in T9 (Р4)                             |
| main scroll › a restored position wins over the fragment                                            | scroll-restore › "Back wins over the fragment"                                                                                                                                                                                                     |
| main scroll › no container yet (the app is still loading): nothing breaks                           | No container any more (the window); `index.ts` resolves `#app` lazily and returns a no-op watcher without it                                                                                                                                       |
| main scroll › the user scrolling stops the wait for the position                                    | scroll-restore › `listenUserIntent` describe; integration › "the user scrolling before the data has loaded…"                                                                                                                                       |
| main scroll › waits for the content to grow without polling, and stops watching at the limit        | scroll-restore › timer/watcher counts in "after the limit…" and `watchContentOf` › "with the restore" › "the limit leaves nothing"                                                                                                                 |
| main scroll › a position reached stops watching the content                                         | scroll-restore › `watchContentOf` › "with the restore" › "content growth brings the position before the limit; then nothing is left"                                                                                                               |
| main scroll › a newer navigation or the user scrolling cancels the wait for a fragment              | scroll-restore › same name                                                                                                                                                                                                                         |
| listenUserScroll › a wheel or a touch inside the scroll container is the user scrolling             | scroll-restore › "a wheel or a touch anywhere in the document"                                                                                                                                                                                     |
| listenUserScroll › a pointerdown on the scrollbar is the user scrolling, one on the content is not  | scroll-restore › "a pointerdown on the window scrollbar; not one on the page"                                                                                                                                                                      |
| listenUserScroll › a scroll key is the user scrolling, other keys and keys in a field are not       | scroll-restore › "a scroll key outside a field; not other keys, not keys in a field"                                                                                                                                                               |
| watchContentOf › sees a v-if root appear with its content                                           | scroll-restore › `watchContentOf` › same name                                                                                                                                                                                                      |
| watchContentOf › watches the size of a root that replaced the first one                             | scroll-restore › `watchContentOf` › same name                                                                                                                                                                                                      |
| watchContentOf › sees content added deep inside a root of fixed height                              | scroll-restore › `watchContentOf` › same name                                                                                                                                                                                                      |
| watchContentOf › stops watching when stopped                                                        | scroll-restore › `watchContentOf` › same name                                                                                                                                                                                                      |
| backForwardTracker › Back is the navigation that restores; a push is not                            | integration › "Back and Forward between query entries…" (a push gets `saved: null`, Back gets 400)                                                                                                                                                 |
| backForwardTracker › a Back redirected by a guard lands without a restore                           | integration › "a Back redirected by a guard gets no saved position: the page opens at the top"                                                                                                                                                     |
| backForwardTracker › a Back that cancels a pending push still restores                              | integration › "a Back that cancels a push still in its guard gets its own saved position"                                                                                                                                                          |

    - e2e: `e2e/mock/scroll-helpers.ts` (`scrollY`, `scrollTo` (instant), `wheel`, plus
      `windowOverflows` and `hasScrollAnchoring`; string expressions, the e2e tsconfig has no DOM
      lib). `main(page)` scroll uses replaced in page-scroll, app-header (Back restores — `scrollY`;
      the `main(page)` visibility check on `/`, `/login` kept: it is not about scrolling),
      account-layout (`fitsWidth` now on the document; "current section again" scrolls the window to
      0), notifications.spec (phone history: document overflows, `wheel`, `scrollY > 0`).
      page-scroll: `/account` last section — `scrollTo(100000)`, `scrollY > 0`, header `y === 0`;
      `/account#sessions` — `scrollY > 0`, section below the header; `/support` — the chat
      overflows, the document does not, a wheel over the chat moves the chat (in `toPass`), then
      `scrollY === 0`, also after `scrollTo(100000)`, the input still in the viewport; `/terms` — the
      document does not overflow. admin-tables (column headers): `scrollY === 0` after scrolling the
      table.
    - Notifications Back, split (Р5): coordinate — "Back from a notification restores the position
      within the first page" (no new rows), `scrollY` ±10 px, all engines; the visible row — the
      three "Back below the first page…" tests (new rows inserted above) measure
      `notification-68`'s distance from the top of the window ±10 px and `test.skip` when
      `CSS.supports('overflow-anchor', 'auto')` is false in the page (reason names Р5). Result:
      **anchoring is supported and the row tests run and pass in all three engines** (`mock`,
      `mock-webkit` Playwright 1.64 WebKit, `mock-firefox`): 0 skipped anywhere.
    - Runs (load average 30–62 on this machine during the runs, other sessions):
        - `pnpm --filter frontend test`: 134 files, **1912 passed** (1926 − 21 removed
          main-scroll + 6 integration + 1 scroll-padding).
        - `pnpm exec vitest run src/router`: 2 files, 42 passed.
        - `pnpm --filter frontend typecheck`: clean. eslint on `src/router`, `src/App.vue`,
          `e2e/mock`: 0 errors, 3 warnings (pre-existing: page-scroll `/login` conditional ×2,
          notifications `waitForTimeout`). Prettier clean.
        - SCROLL_SPECS (existing files: page-scroll, app-header, account-layout, admin-tables,
          admin-staff-mfa), `mock` + `mock-webkit` local, 5 workers: 117 passed, 1 failed
          (`mock-webkit` admin-tables "statuses are badges…", element not found — data under
          load); that file alone in `mock-webkit` `--repeat-each=3`: 15/15. Second full run: 117
          passed, 1 failed (`mock-webkit` app-header "/admin/users (admin, 1280px): 56px").
          `mock-webkit` `--repeat-each=3`, 5 workers: 174 passed, 3 failed, all "element not
          found"/timeouts in non-scroll steps (header variants, admin density, "Unread only");
          the same with `--workers=2` (load average 62): **177/177 passed**. Conclusion: WebKit
          timeouts under load, not the scroll change; `mock` (chromium) 59/59 in every run,
          including `/account#sessions` under the header.
        - `mock-firefox` (Docker helper, all SCROLL_SPECS): **59 passed**, 0 skipped.
        - `notifications.spec.ts` in `mock`: **8 passed**.
        - `grep -rn "main-scroll\|createMainScroll\|backForwardTracker" packages/frontend/src`:
          empty (comments in `scroll-restore.ts` and the specs reworded to "the former `.app-main`
          scroll module").
        - `make check` (alone, from the repo root): first run exit 2 on one backend test,
          `upload-limits.transport.spec.ts` › "does not buffer 20 parallel 50 MiB uploads" (the
          load-sensitive test of the baseline; load average 77), the file alone 7/7 green; second
          run **exit 0**: backend 276 files / 4140, frontend 134 / 1912, landing 6 / 103,
          api-playground 129, shared 140 pass / 0 fail; `check-cold-start` `/login` 133.3 KB of
          133.8 KB.

- T6 (pinned elements, MFA jump; Р5). Files: `src/views/UserAccount.vue`,
  `src/utils/staff-mfa.ts`, `src/components/account/account-sections.ts` (comment only),
  unit tests `src/utils/__tests__/{staff-mfa,navigation-target}.spec.ts`,
  `src/composables/__tests__/useAccessSync.spec.ts`, `src/views/admin/__tests__/admin-pages.spec.ts`,
  `src/views/__tests__/UserAccount.spec.ts` (comment), e2e `e2e/mock/{admin-staff-mfa,account-layout}.spec.ts`,
  `e2e/mock/scroll-helpers.ts` (+ `anchorTop` — a probe of
  `calc(var(--app-header-offset) + var(--space-4))` in `.app-container` — and `topOf`),
  `documentation/{,en/}backend/mfa.md`.
    - `grep -rn "position: sticky" src`: `AppHeader.vue:139` — the header itself (`top: 0`), not a
      pinned element under it, unchanged; `UserAccount.vue:131` `.account-nav` → `top:
calc(var(--app-header-offset) + var(--space-4))` (was `var(--space-4)`, i.e. under the
      header); `assets/admin.css:42` — inside an `ownScroll` table container, unchanged as the task
      says. Nothing else.
    - `staffMfaTarget` → `/account?reason=${reason}#security`; `UserAccount.vue` lost the
      `route.query.section` branch with `onMounted` + `nextTick` + `scrollIntoView` (and the
      `nextTick`/`onMounted` imports); `staffMfaReason` reads only `reason`. The router's fragment
      rule now scrolls to `#security`.
    - Red first (`mock`, 11 tests): 4 failed — admin-staff-mfa ×3 (URL still
      `?section=security&reason=…`), account-layout "a navigation link scrolls…" (nav top 56 px off
      the expected 68: it sat at 16 under the header). Already green before the code change, as T5
      made them so: the new admin-staff-mfa "the address of the explanation opens at the security
      section" (`/account?reason=mfa_required#security`, section top at `anchorTop` ±2 px) and
      account-layout "the link of the current section scrolls to it again" (now: `/account#sessions`
      by URL lands at `anchorTop` ±2, `scrollTo(0)`, click "Active sessions" → same top ±2).
    - `grep -rn "section=security\|section: 'security'" src e2e ../../documentation ../backend/src
--exclude-dir=dist --exclude-dir=node_modules`: empty. Outside the scope, left as history
      (plans of finished features): `docs/plan/ui-polish-plan.md:422`,
      `docs/plan/passkeys-mfa-tasks.md:546`, `docs/plan/passkeys-mfa-plan.md:741`, and this
      feature's own `window-scroll-{plan,tasks}.md`. The backend has no reference.
    - Runs (load average ~19–25):
        - `pnpm --filter frontend test`: 134 files, **1912 passed** (URL expectations changed, no
          tests added or removed).
        - `pnpm --filter frontend typecheck`: exit 0. eslint on the changed files: exit 0, no
          warnings. Prettier clean.
        - `account-layout`, `admin-staff-mfa`, `page-scroll` in `mock` + `mock-webkit` (local,
          `--workers=2`): **54 passed** (27 per engine: 7 + 4 + 16).
        - The same three files in `mock-firefox` (Docker helper): **27 passed**.
        - `pnpm docs:build && pnpm docs:verify`: exit 0, "verify-dist: all checks passed".
        - `make check` (alone, from the repo root; two files beyond the task list changed — the
          `account-sections.ts` comment and `scroll-helpers.ts`): **exit 0**; backend 276 files /
          4140, frontend 134 / 1912, landing 6 / 103, api-playground 129, shared 140 pass / 0
          fail; `check-cold-start` `/login` 133.3 KB of 133.8 KB.

- T7 (modals, Р6). Files: `src/composables/useModalDialog.ts` (+ its spec),
  `src/components/ui/UiModal.vue`, `src/components/auth/AuthModalShell.vue`, new
  `e2e/mock/modal-scroll-lock.spec.ts`; component specs updated for the Teleport:
  `src/components/ui/__tests__/{UiModal,UiConfirmDialog}.spec.ts`,
  `src/components/__tests__/{AuthModals,modal-dialogs}.spec.ts`,
  `src/components/admin/__tests__/RoleChangeDialog.spec.ts`,
  `src/components/account/__tests__/SignInSecurity.spec.ts`,
  `src/views/admin/__tests__/AdminKnowledgeBaseView.spec.ts`.
    - `useModalDialog`: the first dialog of the `openDialogs` stack saves the inline `overflow` of
      `<html>` and sets `hidden`; unlocking runs in the same deferred tick as the page-focus return
      and only when the stack is still empty, then gives back the saved inline value. A dialog
      over a dialog and a replacement in one tick never touch the style.
    - Red first: 5 new unit tests failed (lock, stack, swap, previous inline value, unmount), then
      green. The swap test runs in both watcher orders (`secondFirst`: the opening dialog's watcher
      first, or the closing one's) and counts `<html>` style mutations through a
      `MutationObserver` callback (not `takeRecords()`, which misses records already delivered).
      Mutation check: unlocking synchronously in `closed()` turns "the closing dialog first" red.
    - `UiModal` and `AuthModalShell` render the overlay in `<Teleport to="body">`.
      `overscroll-behavior: contain` on `.ui-modal-panel`, the auth `.modal-overlay` (it scrolls
      itself on a short window) and `.modal-content`.
    - Dialogs checked for styles that relied on a page ancestor (scoped styles survive the Teleport:
      the slot content keeps the parent's `data-v`; the theme is on `<html>`: `data-theme`,
      `.dark-theme`; the only ancestor-defined variable, `--app-header-offset` on `.app-container`,
      is used by no dialog; `assets/admin.css` is under `.admin-content` but no dialog uses its
      classes; no `:deep` targets a dialog; the inherited `color` of `.admin-shell`
      (`--text-primary`) equals the body's `--text-color`, and `.ui-modal-panel` sets its own):
        - `UiConfirmDialog` — no change needed (own scoped classes, global tokens).
        - `AvatarEditorModal` — no change (`.dark-theme .x` scoped rules match `<html>`); opened in
          the new e2e.
        - `AppleInstallDialog` — no change (`.apple-install-fallback` is inside the dialog).
        - `RoleChangeDialog`, `MfaResetDialog` — no change (`--error-color` has a fallback,
          defined nowhere, as before).
        - `AdminUserDetailModal` — no change (`--success` has a fallback); opened in the new e2e.
        - `KnowledgeBaseArticleForm` — no change from the Teleport. Pre-existing, out of scope:
          `--accent-primary` and `--color-danger` are defined nowhere (no fallback), so the focus
          border and the error colour fall back to the inherited/initial value — on any parent.
        - `ReauthDialog` (`layer="top"`, also on `UiModal`) — no change.
        - Sign-in / registration (`AuthModals` → `AuthModalShell`, `assets/auth-forms.css` under
          `.auth-modal`, the panel) — no change; `.dark-theme .modal-overlay` matches `<html>`.
    - e2e `modal-scroll-lock.spec.ts`: `/account` scrolled to 600 → the avatar editor (a 1×1 PNG
      through the file input) → `<html>` `overflow: hidden` → 3 wheel events over the overlay
      (left of the panel), settled over 20 frames → `scrollY` unchanged → Escape → inline overflow
      empty, `scrollY` unchanged; `/login` → "Register": no `<html>` style mutation during the
      switch, still `hidden`, the wheel does not move the window, Escape unlocks;
      `/admin/users` at 1280×420 (`.admin-content` overflows), the user dialog (answer for
      `admin/users-online/*` added: the lenient default crashed the modal render on
      `user.isOnline`), `.admin-content` set midway after opening (the row click itself scrolls it
      to bring the row into view), 3 wheel events over the overlay → `scrollTop` and `scrollY`
      unchanged, also after Escape.
    - **Finding (Р6 premise):** against the pre-T7 code (overlay inside `.admin-content`, no lock)
      the admin scenario **already passes in all three engines** (mock, mock-webkit locally,
      mock-firefox in Docker): a wheel over a `position: fixed` overlay does not chain to its DOM
      ancestor `.admin-content`. So the Teleport is not what keeps `.admin-content` still in these
      engines; it stays (the plan's decision, harmless, and it frees the overlay from page
      stacking contexts), and the test guards the behaviour. The other two scenarios were red on
      the old code in all three engines (`<html>` overflow `''` where `hidden` is expected).
    - Runs (load average high, other sessions):
        - `pnpm --filter frontend test`: 134 files, **1919 passed** (1912 + 6 lock tests + 1
          Teleport placement test in `UiModal.spec.ts`).
        - `pnpm --filter frontend typecheck`: exit 0. eslint on the changed files: exit 0.
          Prettier clean.
        - `modal-scroll-lock.spec.ts`, `mock` + `mock-webkit` (local, `--workers=2`): **6 passed**;
          `mock-firefox` (Docker helper): **3 passed**.
        - `mock`, `--workers=2`: login, register, forgot-password, modal-keyboard, modal-state,
          auth-contrast, auth-look, mfa, passkeys, oauth-link, logout-kept, unauthorized,
          admin-mfa-reset, admin-roles, admin-knowledge-base, admin-users, admin-audit-log,
          admin-tables, admin-staff-mfa, account-profile, notifications, modal-scroll-lock:
          **138 passed**; install-app-chromium, install-app-webkit, header-keyboard, support,
          dashboard: **33 passed**; locale: **8 passed**.
        - `e2e-visual` not run here (T10 covers it).
        - `make check` (alone, from the repo root, load average ~30): **exit 0**; backend 276
          files / 4140, frontend 134 / 1919, landing 103, api-playground 129, shared 140 pass / 0
          fail; `check-cold-start` `/login` 133.4 KB of 133.8 KB.

- T8 (print, Р7). Files: `src/styles.css` (`@media print`: `.app-header`, `.update-notification`,
  `.chunk-load-notice`, `.ai-disclosure-banner` → `display: none !important` — `!important`
  because the header and banners are scoped rules of their components;
  `.app-main.app-main--own-scroll` → `display: block; height: auto; overflow: visible` — the
  doubled class outranks the rule in `App.vue` whatever the stylesheet order),
  `src/views/admin/AdminLayout.vue` (`@media print`: `.admin-shell`, `.admin-body`,
  `.admin-content` → `height: auto; overflow: visible`; `.admin-sidebar` → `display: none`),
  `src/assets/admin.css` (`@media print`: `.table-wrap` → `flex: none; height: auto; overflow:
visible`), new `e2e/mock/print.spec.ts`, `playwright.config.ts` (`mock/print.spec.ts` in
  `SCROLL_SPECS`).
    - e2e (`page.emulateMedia({ media: 'print' })`, 1280×800): `/account` — `.app-header` hidden,
      the AI disclosure banner visible on screen and hidden in print, no ancestor of `#notifications`
      (the last section, `account-sections.ts`) — so none of `.app-main` either — has `overflow` ≠
      `visible` while shorter than its content (`scrollHeight - clientHeight > 1`), `#notifications`
      has a non-zero size and its bottom lies within `document.scrollingElement.scrollHeight`;
      `/admin/users` (40 rows) — the same for the last row (`user-40`), header and `.admin-sidebar`
      hidden. "Bounded height" is read as "clips its content" (`scrollHeight > clientHeight`).
    - Red first (`mock` + `mock-webkit`): 4 failed (header visible). Mutation check (`mock`,
      admin test): without the `.table-wrap` print rule → red (`div.table-wrap` clips); without the
      `.app-main--own-scroll` print rule → red (`div.app-main app-main--own-scroll` clips). Not
      caught, and correct: `overflow: visible` alone dropped from `.table-wrap` or from the admin
      shell — with `height: auto` those boxes no longer clip anything; kept as belt and braces.
    - Sticky column headers (`admin.css:42`) in print: harmless. In the Chromium PDF the column
      header row repeats at the top of every page (y 16 pt) and the first row of the page starts
      below it (y 43 pt): no overlap, no row lost between pages (page 1 ends with row 13, page 2
      starts with 14, page 3 ends with 40).
    - Instead of the manual "Друк у Chrome": PDFs from Playwright Chromium headless
      (`page.pdf({ format: 'A4', printBackground: true })`, a throwaway spec in the scratchpad,
      copied into `e2e/mock/` for the run and removed; nothing committed), text extracted with
      `pdfjs-dist` 4.10.38 (installed in the scratchpad) — positions from `getTextContent()`.
      `/account`: 3 pages; page 2 holds the last section "Notification settings … Choose where else
      they reach you." (its matrix is empty with the mock API); page 3 has no text — the bottom
      padding of the last card spills over at A4 width (document 2271 px at 1280 wide), not lost
      content. `/admin/users`: 3 pages, all 40 rows, `user-40@example.test` on page 3; no header,
      no sidebar text in either PDF.
    - Runs (load average ~20–30):
        - `print.spec.ts`, `mock` + `mock-webkit` (local, `--workers=2`): **4 passed**;
          `mock-firefox` (Docker helper): **2 passed** (run before a type-only cast in the spec's
          evaluate callback, no runtime change).
        - `playwright test --list` for the three mock projects: `print.spec.ts` 2 tests in each of
          `mock`, `mock-webkit`, `mock-firefox`.
        - `pnpm --filter frontend test`: 134 files, **1919 passed** (no unit tests added).
        - `pnpm --filter frontend typecheck`: exit 0. eslint on the changed TS/Vue files: exit 0.
          `pnpm format:check`: clean.
        - `make check` not run (T12); no TS outside the listed files touched.
- T10 (`e2e-visual`). No code change. `pnpm --filter frontend test:visual` on this machine
  against the T0 baselines (9a197809; backed up to the session scratchpad before the run): 64
  compared, **56 identical** (`maxDiffPixelRatio: 0`), **8 differ**. All 8 differ for one reason
  and are explained by Р1: the screenshot is `fullPage: true`, and before the change the document
  was one viewport high (`.app-main` scrolled inside it), so it captured 1280×800 / 390×844; now
  the window scrolls and the full page is the whole document. Check per diff: the top
  viewport-sized crop of the new image against the old baseline differs by at most 5/255 per
  channel (anti-aliasing of text and rounded corners, which are no longer painted in the
  `.app-main` scroller layer); 0 pixels differ at a 2 % fuzz. Below the first screen: the rest of
  the page, as expected. The fixed AI disclosure banner sits at the original viewport position in a
  Chromium full-page capture and covers that strip of the page; it was fixed (and covered the
  bottom of `.app-main`) before the change too, so not a feat-350 defect.
  The other 56 are pixel-identical: no layout shift from `scrollbar-gutter: stable` (headless
  Chromium on macOS uses overlay scrollbars, so the gutter is 0 there), the header, the modals
  (`menu`, `admin-kb-form`) and the short pages (Login, terms, notifications) unchanged.
  Updated baselines (`--update-snapshots -g "(dashboard|account)$"`, 8 passed), each because the
  full-page capture now includes the content below the first screen:
    - `dashboard-light-desktop.png`: 1280×800 → 1280×829.
    - `dashboard-dark-desktop.png`: 1280×800 → 1280×829.
    - `dashboard-light-phone.png`: 390×844 → 390×1248.
    - `dashboard-dark-phone.png`: 390×844 → 390×1248.
    - `account-light-desktop.png`: 1280×800 → 1280×2401.
    - `account-dark-desktop.png`: 1280×800 → 1280×2401.
    - `account-light-phone.png`: 390×844 → 390×2762.
    - `account-dark-phone.png`: 390×844 → 390×2762.
    - Final run: `pnpm test:visual`: **64 passed** (1.1 min). `diff -rq` against the T0 backup:
      exactly these 8 files changed. No defect found; no code fixed.
- T9 (new e2e scenarios; Р4, Р5). Files: `src/views/e2e/ScrollFixtureView.vue` (new),
  `src/router/index.ts`, `src/env.d.ts`, `playwright.config.ts`, `e2e/mock/query-scroll.spec.ts`
  (new), `e2e/mock/page-scroll.spec.ts`, `e2e/mock/scroll-helpers.ts` (+ `settle`: two frames).
    - Fixture: four blocks of 25 rows (48 px) with `#1abc` after the first block (below the first
      screen), `#results` in the middle, `#filters` below it; the buttons (`push ?page=2`,
      `replace ?page=3`, `push ?sort=date#results`, `push #filters`) sit in a `position: fixed`
      bar, so a Playwright click never scrolls the window to the button. The route is spread into
      `routes` under `import.meta.env.VITE_E2E_SCROLL_FIXTURE === 'true'` (lazy import), meta
      `public: true` (no auth guard, no redirect to /login, public header, a normal non-ownScroll
      page). The flag is in the env of the `mock` webServer (shared by `mock-firefox`,
      `mock-webkit`) and in `ImportMetaEnv`. N in `?page=N` is fixed per button (2, 3).
    - Normal build excludes it: `pnpm --filter frontend build`, then
      `grep -rl "ScrollFixture\|__e2e/scroll\|Scroll fixture\|push-sort-date" packages/frontend/dist`
      → nothing (exit 1); the mock build has `dist-e2e-mock/assets/ScrollFixtureView-*.js`.
    - Red first: `query-scroll.spec.ts` in `mock` before the route: 5 failed. Mutation: rule 3 of
      `scroll-restore.ts` comparing `fullPath` instead of `path` → 3 of 5 red (push ?page=2,
      replace, query-only with the same hash); restored.
    - "Back with the data late, scrolling by hand": `/notifications` → a row → `/account`,
      `page.reload()` (empties the list kept in memory; the entry's position stays in
      history.state), hold the notifications API, Back, wheel on the skeleton, release → the
      window stays where the hand left it (±10) and away from the saved position. **Deviation:**
      the task says just "Back with a delayed answer"; without the reload the store still holds
      the list on Back, the page is tall at once and nothing waits. Mutation: `listenUserIntent()`
      not called → red in `mock` and `mock-webkit` (window jumped to 1227).
    - **Reload (`page.reload()` of `/account` scrolled to 800), per engine:** WebKit — restored to
      800 (vue-router writes `scroll` into history.state on `pagehide`; WebKit keeps it, our wait
      restores it after the data); Chromium and Firefox — `history.state.scroll` is `null` after
      the reload (the `pagehide` replaceState is dropped), the page starts at 0. Scenario kept,
      asserting the measured value per engine (`AFTER_RELOAD` in page-scroll.spec.ts). Docs (T11):
      a reload restoring the position is not a guarantee; only WebKit did in Playwright.
    - **Window scrollbar (`mouse.down` at the right edge during a pending wait), per engine:** in
      all three Playwright engines (Chromium, WebKit locally; Firefox in the Linux image) the
      window has no classic scrollbar: `documentElement.clientWidth === innerWidth` (1280) while
      the document overflows (595 > 400). The `pointerdown` at x = 1276 hits page content (a DIV),
      is not taken for the scrollbar, and does not cancel the wait (the window went to the saved
      position, the same as without the press). Not testable in Playwright: no test kept, no skip.
      The scrollbar branch stays covered by the unit test in `scroll-restore.spec.ts`. Docs (T11):
      cancel by dragging the window scrollbar is unverified in e2e in every engine.
    - Runs (machine loaded):
        - `playwright test --list` (three mock projects, the eight SCROLL_SPECS files): 72 tests in
          each of `mock`, `mock-firefox`, `mock-webkit` (page-scroll 18, app-header 28,
          account-layout 7, admin-tables 5, admin-staff-mfa 4, modal-scroll-lock 3,
          query-scroll 5, print 2); 144 in 8 files for `mock-firefox` + `mock-webkit`.
        - All SCROLL_SPECS, `mock` + `mock-webkit` (local, `--workers=2`): **144 passed**.
        - All SCROLL_SPECS, `mock-firefox` (Docker helper): **72 passed** (twice, before and
          after a lint-only refactor of `settle`).
        - page-scroll + query-scroll, `mock` + `mock-webkit` after that refactor: **46 passed**.
        - `pnpm --filter frontend test`: 134 files, **1919 passed**.
        - `pnpm --filter frontend typecheck`: exit 0. eslint on the changed files: 0 errors (2
          pre-existing warnings in page-scroll.spec.ts). Prettier clean.
        - `make check` (alone): first run exit 2 — only the known load-sensitive backend test
          `upload-limits.transport.spec.ts` › "does not buffer 20 parallel 50 MiB uploads" (load
          average ~30; the file alone 7/7 green, as in the baseline); second run **exit 0**:
          `check-bundle-graph` 848 modules, no schema; `check-cold-start` `/login` 133.4 KB of
          133.8 KB; backend 4140, frontend 1919, landing 103, api-playground 129, shared 168,
          documentation 26, 140 pass / 0 fail.

- T11 (docs and comments). Files: `documentation/{,en/}frontend/index.md` (the `.app-main` /
  `main-scroll.ts` sentences of "Router and guard" replaced by a pointer; new `### Прокрутка` /
  `### Scrolling` before "Lazy pages": the seven guarantees, the URL-change table in priority
  order, the anchor lookup and cancel rules, the offset (scroll-padding-top of `html` + the
  anchor's scroll-margin-top, and why), the Р3 `ownScroll` table, modals, page-author rules,
  limits (cancel from the global `beforeEach` not `beforeRouteLeave`; coordinate not row; Safari
  `safari14` target vs scroll anchoring; reload restored only in WebKit; scrollbar `pointerdown`
  unit-tested only), `::: warning Не перевірено` / `Not verified` for physical mobile Safari,
  `scrollBehavior` as a temporary adapter with `::: warning План` / `Plan` for
  `ScrollRestoration`; the `composables/` row links the scroll lock), `src/env.d.ts` (`ownScroll`:
  Р3 contract), comments in `App.vue` (`--app-header-offset` is no longer the anchor margin),
  `router/index.ts` (padding + margin), `router/scroll-restore.ts` (no `.app-main` mention),
  `UserAccount.vue` (`goToSection`), `NotificationsView.vue`, `SupportView.vue`,
  `stores/notifications.ts`, `useModalDialog.ts` and `UiModal.vue` (the Р6 Teleport reason as
  found in T7), `components/ui/README.md` (UiModal into `<body>`, the lock; UiReadingPage height),
  `docs/plan/ui-polish-plan.md` Р1 (replaced by feat-350), `docs/plan/window-scroll-plan.md`
  (dated «Уточнено під час реалізації» notes in Р2, Р3, Р4 reload/scrollbar, Р5 offset and
  anchoring in WebKit, Р6). `UiReadingPage.vue` and `styles.css:344` already had window wording
  (T4). Other docs pages: no `.app-main`, `?section=security` or modal statements left
  (`backend/notifications.md` "scrolls to the section once it appears" is still true).
    - `grep -rn "app-main" packages/frontend/src` outside tests: `App.vue` (markup, styles,
      comments) and `styles.css:591` — the print rule `.app-main.app-main--own-scroll` (CSS, not a
      comment about the scroll container; it must outrank the App.vue rule).
    - Runs: `pnpm docs:build && pnpm docs:verify`: exit 0, "verify-dist: all checks passed" (both
      anchors rendered); `pnpm format:check`: clean; eslint on the 10 changed TS/Vue files: exit 0;
      `pnpm --filter frontend typecheck`: exit 0; `pnpm --filter frontend test`: 134 files, **1919
      passed**.
    - Out of scope, reported only: `KnowledgeBaseArticleForm` uses `--accent-primary` and
      `--color-danger`, defined nowhere, without a fallback (pre-existing).

- Review of the fragment hold (f633f6ee), 2026-12-06: Tab was not user input, so a Tab within
  3000 ms of a fragment landing (or during a wait) moved the focus, the browser scrolled the
  focused element into view, and the hold pulled the window back with the focus off screen. Tab
  (and Shift+Tab), in a field too, now cancels like a scroll key (`listenUserIntent`); unit test
  "Tab and Shift+Tab, in a field too" red first, then green; docs (both locales) list Tab with
  the inputs that cancel. `vitest src/router`: 2 files, 56 passed; `pnpm --filter frontend test`: 135 files,
  **1935 passed**; page-scroll, account-layout, query-scroll, modal-scroll-lock in `mock` +
  `mock-webkit`: **78 passed**; page-scroll, account-layout, query-scroll in `mock-firefox` (Docker):
  **36 passed**; `pnpm docs:build && pnpm docs:verify`: exit 0; `make check` (alone): **exit 0**
  (bundle graph 849 modules, `/login` 133.7 KB of 133.8 KB, backend 4140, frontend 1935, landing
  103, api-playground 129).

## Evidence of Completion

T12, on `54ee40f0` (branch head before this evidence commit), 2026-12-05, this machine (Apple M1
Pro, macOS 27.2.1, Playwright 1.64.1), load average 7–15 during the runs. Logs:
`<scratchpad>/t12-*.log` (session scratchpad, not in the repo).

- `make check` (alone, repo root): **exit 0 on the first run**, 3 min 27 s.
  `check-bundle-graph` 848 modules; `check-cold-start` `/login` 133.4 KB of 133.8 KB; backend
  276 files / **4140** passed, frontend 134 / **1919**, landing 6 / **103**, api-playground 12 /
  **129**, shared **168** pass / 0 fail, documentation **26** / 0 fail, final suite **140** pass /
  0 fail / 0 skipped. The load-sensitive `upload-limits.transport.spec.ts` did not fail this time.
- **Fix-up (Back to `/account`), on top of `05db3c95`, 2026-12-06:** +2 tests in
  `page-scroll.spec.ts`, so the totals below become **mock 268, mock-webkit 74, mock-firefox 74
  (437 in all)**; only the scroll specs and the unit/visual suites were re-run, not the other
  `mock` files (no shared code changed for them).
    - SCROLL_SPECS, `mock` + `mock-webkit` (local, `--workers=2`): **148 passed** (twice: before
      and after the CSS change of the card row).
    - SCROLL_SPECS, `mock-firefox` (Docker helper): **74 passed** (run 2 and run 4); run 1 had 73
      passed + 1 failed (`query-scroll` › "push ?page=2…", scrollTo(400) read 456; the file
      alone `--repeat-each=5`: 25/25 passed), run 3 had 73 + 1 failed (the pre-existing
      `/account#sessions` Firefox flake above).
    - `pnpm --filter frontend test`: 135 files, **1921 passed**. `pnpm --filter frontend
typecheck`: exit 0. eslint on the changed files: 0 errors, 2 pre-existing warnings.
      `pnpm format:check`: clean. `pnpm docs:build && pnpm docs:verify`: exit 0.
    - `pnpm --filter frontend test:visual`: **64 passed** (after the card-row change; see the
      fix-up finding).
    - `make check` (alone): **exit 0** (after the last code change; also exit 0 once
      before it): `check-bundle-graph` 849 modules; `check-cold-start` `/login` 133.5 KB of 133.8
      KB; backend **4140**, frontend **1921**, landing **103**, api-playground **129**, shared
      **168** / 0 fail, documentation **26** / 0 fail, final suite **140** / 0 fail / 0 skipped.
- `pnpm --filter frontend test:e2e`, every project, **431 executed, 431 passed, 0 skipped** at the
  end (after the reruns below):

    | Project       | Tests | Passed | Failed | Skipped | Where                                    |
    | ------------- | ----- | ------ | ------ | ------- | ---------------------------------------- |
    | chromium      | 3     | 3      | 0      | 0       | local, preview on 4173 (see below)       |
    | firefox       | 3     | 3      | 0      | 0       | Docker helper (dev server in container)  |
    | webkit        | 3     | 3      | 0      | 0       | local, preview on 4173                   |
    | Mobile Safari | 3     | 3      | 0      | 0       | local, preview on 4173                   |
    | mock          | 266   | 266    | 0      | 0       | local 265 + `install-app-firefox` Docker |
    | mock-webkit   | 72    | 72     | 0      | 0       | local                                    |
    | mock-firefox  | 72    | 72     | 0      | 0       | Docker helper                            |
    | sentry        | 9     | 9      | 0      | 0       | local                                    |
    - `mock` 253 → 266 (+13: modal-scroll-lock 3, query-scroll 5, print 2, page-scroll +2,
      admin-staff-mfa +1); `mock-webkit` and `mock-firefox` are new (72 each, the eight
      SCROLL_SPECS). The three `skip`-guarded anchoring tests ran in all three engines.
    - Run 1, local, every project but Firefox, default workers: 1 min 44 s wall (Playwright
      1.7 m), **348 passed, 8 failed**. 6 failures: `mobile-layout` ×2 in `chromium`, `webkit`,
      `Mobile Safari` — **environment**: port 5173 is held by another project's Vite dev server
      (`amamixbox-shop/packages/admin`), and `reuseExistingServer` sent these projects to that app
      ("Page not found"); not killed (not ours). 1: `[mock] install-app-firefox` — the known local
      Firefox launch failure. 1: `[mock-webkit] modal-scroll-lock` › `/admin/users` dialog — the
      table had not rendered in 5 s (page snapshot: only the AI banner), the WebKit-under-load
      timeout seen in T5; the file alone in `mock-webkit` `--repeat-each=3`: **9/9 passed**.
    - Run 2, local, `--workers=2 --project=mock --project=mock-webkit --project=sentry`: 2 min 05
      s wall, **346 passed, 1 failed** (only `install-app-firefox`, Firefox launch): mock 265,
      mock-webkit 72, sentry 9.
    - Docker helper `--project=firefox --project=mock-firefox`: **75 passed** (firefox 3,
      mock-firefox 72), 1.1 m (1 min 31 s with the container); `--project=mock
e2e/mock/install-app-firefox.spec.ts`: **1 passed**.
    - `chromium`, `webkit`, `Mobile Safari` through the CI path because of the foreign server on
      5173: `pnpm --filter frontend build` (exit 0), then `CI=1 playwright test --retries=0
--workers=3` (preview of `dist/` on 4173): **9 passed** (18.6 s).
    - Time against T0 (1 min 17 s wall for 274 tests, local, default workers): run 1 took 1 min
      44 s for 356 tests (+27 s, +82 tests, two of the 6 foreign-server failures were 30 s
      timeouts); the Firefox projects add ~1.1 m in Docker. Per test the time is about the same.

- `pnpm --filter frontend test:visual`: **64 passed** (1.1 m), against the T10 baselines.
- `pnpm docs:build && pnpm docs:verify`: exit 0, "verify-dist: all checks passed".
- `grep -rn "main-scroll\|createMainScroll\|backForwardTracker" packages/frontend/src`: empty
  (exit 1).
- **Automated browser walk-through** (instead of a hand check; not a manual check): a throwaway
  spec (`<scratchpad>/t12-walk/zz-walk*.ts`, copied into `e2e/mock/` for the run, removed, nothing
  committed) against the mock build, project `mock`, Chromium and WebKit (`test.use({ browserName
})`), 1280×800, **12 passed**. Screenshots and PDFs:
  `/private/tmp/claude-501/-Users-aleksandrblazheiko-NodeJs-itvibe-template/e1b41cfc-ec53-4cb1-9b06-0c5c1bdc84cf/scratchpad/t12-walk/out/`
  (`{chromium,webkit}-01…17-*.png`, `print-account.pdf`, `print-admin-users.pdf`). Seen:
    - `/account`: the wheel scrolls the window (1200 / 600), header at y 0; the link "Active
      sessions" puts the section at 72 / 73 px under the 56 px header, the navigation pinned at 72
      and highlighting the section (screenshot 03); `/account#security` by URL lands "Sign-in
      security" at 72 / 73 (06).
    - `/notifications`: "show more" keeps the position (1530 → 1532 / 1529 → 1529); a row of the
      second page → `/account` → Back: 3380 = saved 3380 (WebKit 3379 = 3379), the row at the same
      377 px, the visited row grey (10).
    - `/support` 1280 and 375: document = viewport (800 / 667), `scrollY` 0 after a wheel and
      `scrollTo(100000)`, the input fully in view (11), the chat scrolls.
    - `/admin/users`, user dialog over a table scrolled to 643 / 631: two wheels over the overlay,
      then Escape — `.table-wrap`, `.admin-content` and the window unchanged (13, 14).
    - Print (emulated `print` full-page screenshots in both engines; `page.pdf` A4 in Chromium):
      `/account` — no header, every section through "Notification settings" (PDF 3 pages, the
      last section on page 2, page 3 empty: the bottom padding, as in T8); `/admin/users` — no
      header, no sidebar, rows 1…40 (PDF 3 pages, `user-40` on page 3).
- **Finding (fixed in the fix-up below): Back to `/account` did not keep the coordinate.**
  `/account` scrolled to 1000 → `/support` → Back: the router applies 1000 (history.state.scroll
  1000), then the window ends at **927** in Chromium and WebKit; `/account#notifications` at the
  bottom (1527) → `/support` → Back: ends at **1368** (−159) in both (screenshot
  `webkit-05-account-back.png`: the navigation highlights "Notification settings", the view
  stops at "Push notifications"). Measured (`<scratchpad>/t12-walk/zz-probe*.ts`): right after
  Back the document range is 1686, not 1527 — the sections still loading their data are taller,
  the wait for the position ends at once (the page is tall enough), then the sections above
  shrink when their data comes (73 px is `SignInSecurity`, as in T5) and scroll anchoring keeps
  the visible content, moving the window up. Guarantee 4 of the docs says Back brings back the
  coordinate "for a page that loads its data after it mounts"; the limit "the coordinate, not
  the row" does not cover a drift of the coordinate itself. `/notifications` (list in the store)
  is not affected. A decision for the owner: accept and document, or a fix (for example, section
  placeholders of the final height, or waiting for the data rather than for the height).
- **Fix-up, Back to `/account` (owner decision 2026-12-05): fixed.** Back lands at the saved
  coordinate (±10 px) once every section has its data.
    - Re-measured with realistic fakes (TOTP + 1 passkey, 3 sessions, 1 Google sign-in method,
      the preference matrix), 1280×800: the T12 numbers (927, 1368) came from the lenient
      `{ status: 'success' }` fakes, under which `SignInSecurity` throws in render (no `totp`) and
      ends _shorter_ than its "Loading…" state. With real data the sections **grow** when the
      data comes, which drifts the other way (anchoring pushes the window down). Height of each
      section, loading → loaded, before the fix (first visit and Back alike), 1280 px:
      `security` 119 → 355, `sessions` 131 → 516, `sign-in-methods` 100 → 148, `notifications`
      100 → 179; `profile` 434, `password` 219, `contacts` 363, `appearance` 304, `push` 200
      unchanged; document range 1686 → 2433. At 375 px: 119 → 558, 170 → 798, 119 → 196, 119 → 198. Minimal data (TOTP off, no passkey, one session, no method), 1280: 119 → 299, 131 →
      263, 100 → 119, 100 → 179. So no fixed skeleton fits: the final height depends on the
      account's data.
    - Fix: `AccountSection` takes `busy` (the section's first data has not come or failed;
      `aria-busy` while so). When the page is left, every section that is not busy remembers its
      height at its width (`components/account/section-heights.ts`, in memory for the app's run);
      a busy section mounted at the same width keeps that height as `min-height` (the card's row
      takes it: `grid-template-rows: auto; grid-auto-rows: 1fr`). `busy` per section:
      `SignInSecurity` until the MFA status and then the passkey list have settled (`PasskeyList`
      emits `settled`), `ActiveSessions` `!loaded && error === null`, `AccountSignInMethods`
      `!loaded && message === ''`, `NotificationPreferences` `!loaded && error === null`. The
      other sections do not change height. After the fix, on Back, every section has its final
      height while still loading (rich data, 1280: 355 / 516 / 148 / 179, document 2433, the
      same as loaded).
    - Red first: `page-scroll.spec.ts` › "Back to /account (mid-page, scrolled to 1000)" failed
      in `mock` and `mock-webkit` by **236 px**; "(at the bottom through #notifications)"
      **passed already** on the old code with real data (the saved bottom, document range 2433, is
      beyond the loading document's 1686, so the router waited for the height); it stays as a guard. Both answers late
      (600 ms) on every visit. After the fix both green in all three engines.
    - Residual: no reserve on a first visit or after a reload (memory only), at another width,
      or when the data changed between the visits (a session ended elsewhere): then the window
      moves by the change in height of the sections above. Documented in «Прокрутка» /
      «Scrolling» (page-author rule + limit).
    - Unit: `AccountSection.spec.ts` (2 tests: reserve, no reserve on first visit / other width
      / left busy). `e2e-visual`: first run 4 `account` diffs (+12 px) from an empty grid track
      in the lenient-fake security section whose card does not render; changed to an implicit
      card row, then **64 passed** against the T10 baselines, none updated.
    - Pre-existing Firefox flake (fixed in the stabilization below): `page-scroll` ›
      "`/account#sessions` opens at the section, its top not under the header" (375 px, lenient
      fakes) fails in `mock-firefox` with the section at −5.5 px: **2 of 10 at `05db3c95`**
      (before this fix-up), 3 of 10 with it. The cause is the T5 shrink of the crashing security
      section under the lenient fakes, which Firefox's anchoring sometimes does not compensate.
- **Stabilization: the two Firefox flakes fixed (tests only, no `src/` change), 2026-12-06.**
    - `query-scroll` › "push ?page=2…" read 456 for 400: the header is its own async chunk
      (`App.vue`, `defineAsyncComponent`) and can arrive after the fixture is visible; inserted
      above a window scrolled to 400 it moves the content by its 56 px and scroll anchoring moves
      the window with it. Reproduced on purpose in Chromium by delaying `AppHeader-*.js` 1.5 s:
      400 → 456. Fix: the spec opens the fixture through `open()`, which also waits for
      `app-header` (all five tests). Tolerances unchanged.
    - `/account` specs: shared realistic fakes in `e2e/mock/account-fakes.ts` (`serveAccount`,
      `accountLoaded`, `sessionView`, `ACCOUNT_DATA_DELAY_MS`; moved out of `page-scroll`), used
      by `page-scroll`, `account-layout`, `app-header`, `admin-staff-mfa` (+ an empty passkey list,
      as its MFA status says), `modal-scroll-lock`, `print`. Before, under the lenient
      `{ status: 'success' }` answers, four `/account` sections threw in render (console,
      Chromium): `TypeError … reading 'enabled'` (security, no `totp`), `… reading 'length'`
      (sign-in methods), pageerror `… reading 'id'` (sessions); the notification
      preferences card stayed empty. After: no render error on `/account` in any of the three engines (fixture
      temporarily logging console errors and page errors, whole SCROLL_SPECS run; not committed).
      Remaining render errors under lenient fakes are on admin pages only (`/admin/users`
      `… reading 'length'`, `/admin/user-online` `e.data.items is not iterable`), out of scope.
      Not an app defect: the MFA status contract (`MfaStatusResponseSchema`) always has `totp`;
      only a contract-breaking answer crashes the section (the client does not validate).
    - New finding with realistic data (reported, app not changed): a fragment is landed on once,
      when its element exists; the sections above then grow when their data comes. When the
      answers arrive in the same frame as the router's scroll, Firefox's scroll anchoring
      sometimes does not compensate: probe `/account#sessions`, answers at once, Firefox (Docker)
      `--repeat-each=10`: 1280 px 1 of 10 lands **236 px** low (security 119 → 355), 375 px 2 of
      10 **439 px** low (119 → 558); answers 600 ms late: 0 of 20. Chromium and WebKit
      (`--repeat-each=5`) 0 of 40 either way (≤ 1.3 px). The target stays below the header, never under it. The tests of
      the landing (`page-scroll` `#sessions`, `account-layout` "the link of the current section")
      therefore get the data 600 ms late (`ACCOUNT_DATA_DELAY_MS`) and check the top again once
      it has come; the other `/account` tests wait for `accountLoaded` before they scroll,
      reload or click (the WebKit `page.reload` of "Back with the data late" was interrupted,
      "Frame load interrupted", 5 of 10, while the sections still loaded; 10 of 10 after).
    - Repeats: the two fixed tests (+ `account-layout` "the link of the current section" and "a
      navigation link scrolls…") `--repeat-each=10 --workers=2`: `mock-firefox` (Docker) **40
      passed**, `mock` + `mock-webkit` (local) **80 passed**; the two fixed tests alone before
      that: `mock-firefox` 20 passed, `mock` + `mock-webkit` 40 passed.
    - SCROLL_SPECS once: `mock` + `mock-webkit` **148 passed**, `mock-firefox` **74 passed**.
      `pnpm --filter frontend test` 135 files, **1921 passed**; `pnpm --filter frontend
typecheck` exit 0; eslint on the changed e2e files 0 errors, 2 pre-existing warnings;
      `pnpm format:check` clean. Test counts unchanged (437 in all).
- **Fragment hold (owner decision 2026-12-06, inside feat-350): fixed.** The stabilization
  finding (a fragment landed once, the sections above then grow; Firefox's anchoring sometimes
  does not compensate) is fixed in `scroll-restore.ts`, no page-specific code.
    - Design: when rule 4 lands on an element, `hold(element)` starts. Its first check is on the
      next animation frame (the router scrolls in a microtask after `behavior` returns or its
      promise settles; the integration test pins the order: the router's `scrollTo` first). From
      then, on each `watchContent` signal and on the frame after it, if the element's top is more
      than 1 px off its landing offset (scroll-padding-top + scroll-margin-top, the same
      `offsetOf` the landing uses), an instant `win.scrollTo` puts it back, clamped to the scroll
      range (a target below the range is not chased). It ends after `waitMs` (3000 ms) from the
      landing, on `cancel()` (a newer navigation, the next `behavior`, user intent through
      `listenUserIntent`), or when the element is disconnected; it leaves no timer, frame or
      observer. `requestAnimationFrame`/`cancelAnimationFrame`/`scrollTo` come through `win`.
    - Back/Forward with `savedPosition` is **not** held (owner asked for fragments only); it keeps
      the wait for the height plus the remembered section heights. Not added; no Back drift was
      measured with the section-height fix-up.
    - Tried and dropped: ending the hold when the window moved while the element stayed put in
      the document (to leave a page's own script scroll alone). Probe in Firefox (Docker, 40
      runs): once, ~100 ms after the hold had put `#sessions` back (1244), Firefox moved the
      window up by exactly the first growth (183 px, 1244 → 1061) with the element unmoved in
      the document; that rule took it for a foreign scroll and released, leaving the section 183
      px low (the `account-layout` flake: 2 of 60). So every displacement is undone; only user
      input ends the hold. Consequence (documented as a limit): a script scroll within 3 s of a
      fragment landing is undone on the next content change. Two e2e steps that stood for a user
      scroll with `window.scrollTo` now go through `userScrollTo` (a wheel event, then
      `scrollTo`): `query-scroll` "only the query changes…" (it failed in `mock` and
      `mock-webkit` with the hold) and `account-layout` "the link of the current section…".
    - Red first. Unit: 12 new hold tests in `scroll-restore.spec.ts` (10 written first; +1 adjusted: the wait's
      end now leaves the hold's frame and timer), 6 of the first set failed before the code (the 2 on a foreign window move came with the redesign); integration test
      (router order + correction) failed without the code. e2e: `page-scroll` `#sessions` now at
      1280 and 375, data at once and 600 ms late (4 tests, asserts the top within 2 px of the
      anchor offset, not only "below the header"); `account-layout` "the link of the current
      section…" at once and late (2 tests); `LANDINGS` in `account-fakes.ts`. Before the fix,
      `mock-firefox` `--repeat-each=10 --workers=2`: **58 passed, 2 failed** (`#sessions` 1280
      data at once, 236.2 px off).
    - After the fix: `mock-firefox` (Docker) the 6 tests `--repeat-each=20 --workers=2`: **120
      passed**; the 3 "data at once" tests `--repeat-each=40`: **120 passed**; `mock` +
      `mock-webkit` (local) the 6 tests `--repeat-each=10 --workers=2`: **120 passed**.
    - SCROLL_SPECS once: `mock` + `mock-webkit` **156 passed**, `mock-firefox` **78 passed**.
      Unit: `pnpm --filter frontend test` 135 files, **1934 passed**. Typecheck exit 0. eslint on
      the changed files 0 errors, 2 pre-existing warnings (`page-scroll` conditionals in an older
      test). `pnpm format:check` clean. Test counts: +4 per scroll engine (`page-scroll` +3,
      `account-layout` +1): mock 272, mock-webkit 78, mock-firefox 78 (449 in all).
    - `make check` (alone): **exit 0**; `check-bundle-graph` 849 modules; `check-cold-start`
      `/login` 133.7 KB of 133.8 KB; backend 276 / **4140**, frontend 135 / **1934**, landing
      **103**, api-playground **129**, shared **168** / 0 fail, documentation **26** / 0 fail,
      final suite **140** / 0 fail / 0 skipped. `pnpm --filter frontend test:visual`: **64
      passed**. `pnpm docs:build && pnpm docs:verify`: exit 0, "all checks passed".
- Walk-through artefact, not a defect: Playwright's `locator.click()` on the sticky header link
  `/support` first scrolls the window (Chromium 1000 → 600, WebKit → 953), so vue-router saves
  the moved position; the walk-through clicks by coordinates instead.
- Out of scope, reported only: the `/admin/users` user dialog shows its title twice ("User
  Details" at the panel's top edge and in its header): `AdminUserDetailModal.vue` passes an empty
  `<template #header />`, so `UiModal`'s fallback `<h3>` renders; unchanged since before
  feat-350 (`git diff 9a197809` of the file is empty), nothing hid it before the Teleport.
- T9 findings (kept): reload restores the position only in WebKit (Chromium and Firefox 0);
  cancelling by the window scrollbar is unit-tested only (overlay scrollbars in all three
  Playwright engines); scroll anchoring present and the row tests run in all three engines.
- T10: 64 `e2e-visual` baselines, 8 updated (dashboard and account full-page, light/dark,
  desktop/phone), 56 identical.
- **Pending: physical iPhone (owner)** — Safari: the address bar hides on `/account`; a tap on
  the status bar goes to the top; `/support` with the on-screen keyboard; a modal on a scrolled
  page; pull-to-refresh. Model and iOS version to be recorded here.
- Pending: the implementation PR into `dev` and the coordination PR `feat-350` → `review` (not
  opened in this session).

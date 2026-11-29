# feat-291 · Frontend: feat-290 follow-ups

Branch `feat/fe-290-follow-ups`, owner Blazheiko. The follow-ups recorded in the feat-290 evidence, one commit each. `<pwa-install>` in a `Teleport` is not here: it belongs to the blocked feat-281.

## Done

### Sentry chunk and single-flight (`sentry-service.ts`, new `sentry-sdk.ts`, `sentry-replay.ts`)

- The service took the whole `@sentry/vue` namespace, so its chunk carried everything the package exports, Session Replay with rrweb among it.
    - `sentry-sdk.ts` re-exports the names the service uses.
    - `sentry-replay.ts` is Replay alone, loaded next to the SDK only when a replay rate is above zero.
    - The integration still goes to `init`, so a replay starts with the page as before.
- `vite build` with Sentry on:

|            | before               | after                                                      |
| ---------- | -------------------- | ---------------------------------------------------------- |
| Replay off | 449 KB / 151 KB gzip | 181 KB / 64 KB gzip (`sentry-sdk` + shared `networkUtils`) |
| Replay on  | 449 KB / 151 KB gzip | 313 KB / 106 KB gzip (+ `sentry-replay`)                   |

- `init` returns the promise of the load in flight to a second call (single-flight).
- **Test found on the way.** `sentry-tracing.spec` called `app.use(router)` before `init`, the opposite of `main.ts` (feat-280).
    - `app.use` starts the first navigation, which raced the SDK's router hook.
    - The test passed only while `init` took few microtasks.
    - It now follows the order of `main.ts`, and it is green on the old service too.
- **A test that did not discriminate.** Under `vi.doMock`, a second concurrent dynamic import resolved to the real SDK, so counting the mock's `init` calls passed on the old code. The single-flight test now checks that both calls get the same promise.

### `UiConfirmDialog` on `UiButton`

- `UiButton` gets:
    - a `danger` variant, on the `--danger-color` token; the dialog used the `#b91c1c` fallback of an undefined `--error-color`, so the red is a shade different;
    - a `:focus-visible` outline;
    - disabled and loading looks.
- The dialog drops its own button styles. While the action runs, the confirm button is the one loading (`aria-busy`).
- The old classes stay in `SignInSecurity.vue`, which is not part of this follow-up.

### Listeners and dead code

- The state store removes its display-mode and resize listeners in `onScopeDispose`.
- The system-theme listener of `App.vue` is named and removed on unmount.
- The commented-out blocks of `App.vue` are gone.
- `useKnowledgeBaseInit` returns when the page went during `startInit` (no status request after).

### passkeys e2e-live

- The fixed `waitForTimeout(500)` is replaced. An init script counts the calls of `navigator.credentials.get`, and the step waits until the autofill request has started.

## Evidence of Completion

- **Unit tests.**
    - Sentry suites: 24.
    - `src/components`: 221.
    - `src/stores`: 74.
    - `AdminKnowledgeBaseView`: 13.
    - The new tests fail on the old code (checked by switching only the source files back):
        - lazy Replay: 1;
        - single-flight: 1;
        - store listeners: 1;
        - KB start after unmount: 1.
- `playwright --project=sentry` (a real build with Sentry and Replay masking): 9 passed, before and after the `init` change.
- `test:visual`: 28/28 equal to baselines taken on `main`.
- passkeys: not run locally, because the local e2e-live database has an older schema; CI `e2e-live` is the evidence.
- `make check`: exit 0 (frontend 1112 tests, backend 3989; `/login` max 179.3 KB, budget 182.1 KB: +0.2 KB from the `UiButton` styles).
- `pnpm --filter frontend test:e2e`: 156 passed.
- CI e2e-live on #953, attempt 1: two tests failed, and neither is the passkey step changed here.
    - `passkeys` recovery: account creation, the email verification API answered 400.
    - `session-revocation` password change: the session was lost, and the page showed the sign-in dialog.
    - Attempt 2 (rerun of the failed job): all green. No backend or auth change in this PR; recorded as a flake of the live stack.

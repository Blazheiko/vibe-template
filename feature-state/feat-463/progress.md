# feat-463: i18n:check

Task list: docs/plan/template-simplification-f6-tasks.md (section feat-463).

## State

- Done 2026-12-16: `packages/frontend/scripts/check-i18n.mjs` (`pnpm i18n:check`, root `check:i18n`, `make check-i18n`, in `check-static`), 16 specs, docs in both locales.

## Evidence of Completion

- `make check`: exit 0 (frontend 2110 tests, backend 4632, landing 103); `/login` 143.5 of 147.5 KB; `check-i18n: en, pl, uk agree on 688 keys; 16 unused key(s)`.
- `pnpm docs:build && pnpm docs:verify`: passed; documentation tests 51/51 (reference/make.md and reference/scripts.md list the new target and scripts).
- `base` project (`make new-project NAME=f6-check PROFILE=base`): the script exits 0, 88 unused keys (module keys), so `--strict-unused` stays off.
- Two earlier `make check` runs failed on my own gaps (an unused `KEY` constant for eslint; the new target and scripts missing from the reference pages), both fixed.
- Found nothing to fix in the locales: keys and parameters already agree (also covered by locales.spec.ts); the 16 unused keys stay warnings: common.save/close/delete/edit/back/send (shared vocabulary), auth.identifierInvalid/phonePlaceholder/errorPhone/errorPhoneInvalid, account.signInMethods.noPasswordHint/errorPasswordRequired/errorPasswordIncorrect/errorRecentSignIn, account.settings.darkMode, auditLog.details.metadata.

## Notes for Next Session

feat-464: `t(variable)` files are listed in `DYNAMIC_EXCEPTIONS`; a new screen that computes a key adds its file there with a reason.

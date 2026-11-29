# feat-287 · SupportView and large admin pages split

Tasks T50–T53 of [docs/plan/frontend-tasks.md](../../docs/plan/frontend-tasks.md). Branch `feat/fe-support-admin-split`, owner Blazheiko.

## State

All tasks done; ready for review.

## Changes

- **T50** (own commit, before any move; green on the old code). New `e2e/mock/support.spec.ts` (4: empty history, history with an earlier page put in front, clearing, a failed load) and `admin-knowledge-base.spec.ts` + list, create, edit (5 in all). No spec covered these screens beyond opening them.
- **T51.**
    - `composables/useSupportChat.ts`: opening the chat, sending and following the streamed answer, the history pages, a lost connection; `SupportView.vue` keeps the markup (840 → 647 lines). `useSupportChat.spec.ts` (4: history on mount, a send followed only by its own answer events, Enter vs Shift+Enter, listeners and a partial answer dropped on unmount).
    - Knowledge base: `components/admin/KnowledgeBaseArticleForm.vue` (the article form, now on `UiModal` instead of a hand-made overlay), `composables/useKnowledgeBaseInit.ts` (start the initialisation, poll its progress, stop on unmount); the page keeps the list and row actions (795 → 531 lines).
    - Audit log: `composables/useAuditLogQuery.ts` (filters, query string, pages, the reloads on a query or `audit.read` change), `components/admin/AuditLogFilters.vue` (the form, `v-model`); the page keeps the table and its labels (679 → 370 lines).
- Found while doing it: `vue-tsc` and ESLint do not parse a `<style>` block; a stray selector left by the move was caught only by `vite build` (the mock e2e build). Checked with a build before each commit after that.

## Evidence of Completion

- Unit: `src/views/admin` 43, `SupportView.spec` 6, `useSupportChat.spec` 4.
- Mock e2e of the touched screens: support 4, knowledge base 5, audit log 1, admin roles / staff MFA green.
- `make check`: exit 0 (frontend 1090 tests, backend 3989; `check-cold-start-budget: /login max 179.1 KB (uk)`).
- `pnpm --filter frontend test:e2e`: 156 passed (149 + support 4 + knowledge base 3 new).

## Notes for Next Session

- This is the last feature of the frontend plan; `feat-281` stays blocked, `AuthModalShell` on `UiModal` is the follow-up of feat-285.

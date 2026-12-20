# feat-485 — Explicit e2e network checks and UI test helpers

## State

Branch from origin/dev at 5cfe5fe9. Plan: docs/quality/code-quality-gaps.md, "P2. Мережеві перевірки e2e" and "P3. Помічники для тестів UI".

## Plan

1. Shared Playwright helper in `e2e/mock/` with explicit per-action expectations (method, URL, count, mocked status, UI result); one-shot error responses. No time-based detectors.
2. Double-submit and API-error tests for key forms (useApiForm guarantees).
3. Request budget for 1–2 concrete scenarios.
4. Reusable lookups for repeated table/form/dialog patterns; role/label/testid over unjustified CSS selectors (`.app-header`, `#sessions`).
5. Repeated runs for stability; docs for the helper.

## Evidence of Completion

Pending verification.

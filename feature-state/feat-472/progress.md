# feat-472 — F6 review corrections

## State

Branch from origin/dev at 912b8548. The sandbox denied the tsx IPC socket during the initial migration check. A clean run of ./init.sh outside the sandbox verified the baseline.

## Plan

1. Reproduce an interrupted quiet refresh and invalid typed calls with regression tests.
2. Preserve required contract inputs and keep pagination from superseding a refresh.
3. Show generated screen failures, add table semantics and match mock requests exactly.
4. Verify generated screens in disposable base and full profiles, including database persistence and removal.

## Evidence of Completion

Pending verification.

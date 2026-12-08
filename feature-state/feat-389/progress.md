# feat-389 — gen:resource safety: never lose hand edits, never break the migration chain

Owner: Blazheiko. Branch: `fix/feat-389-gen-resource-safety` (from origin/dev 034c37a9).

## Reported defects, reproduced on origin/dev 034c37a9 (real drizzle-kit, scratch worktree)

| #   | Defect                                                           | Reproduced?                                                                                                                                                                                                    |
| --- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1a  | `--remove` deletes a generated file edited by hand (marker kept) | Yes: `// my hand edit` appended to demo-item-service.ts, `--remove demo-items` deleted it, exit 0                                                                                                              |
| 1b  | registration changed by hand: deletes first, reports after       | Yes, worse: `demoItemRoutes, // hand` in http-routes.ts; `--remove` deleted the feature, exit 0, no report (the leftover check only looked at untouched files), http-routes.ts left naming the deleted feature |
| 2a  | migration captures an unrelated pending schema change            | Yes: a `stray_things` table added to schema.ts without a migration; `gen:resource demo-items` wrote both CREATE TABLEs into `*_create_demo_items`                                                              |
| 2b  | `--remove` of an older migration breaks the prevIds chain        | Yes: demo-items then probe-gadgets, `--remove demo-items` exit 0; probe_gadgets snapshot prevIds names the deleted id; `db:check-drift` fails                                                                  |
| 3   | `demo-1items --singular demo1items` passes the name check        | Yes, passes (One == Many == `Demo1items`); on 034c37a9 the identifier list had no literal duplicate, but list and row names coincide                                                                           |

## Baseline

`./init.sh` under the shared lock: see Evidence (it started before the first edit; edits landed while it ran).

## Evidence of Completion

(filled after the final run)

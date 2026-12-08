---
name: backend-feature
description: >
    Adds a new backend feature (resource, endpoint group, API domain) in the feature form of this
    project: runs `pnpm gen:resource <name>` to generate the table, the drizzle-kit migration, the
    row id, app/features/<name>/ (repository, transformer, service, controller, routes, index, specs,
    PG test), the shared contract and schemas, the route registration and a documentation stub, then
    customises the generated code to the requested resource (columns, rules, access, extra routes).
    Use this skill whenever the user wants to add a new resource, endpoint, domain, or API feature
    to the backend — even if they just say "add X feature", "create Y endpoint", "I need an API for Z",
    or "how do I add X to the backend".
---

# Backend feature

Sources of truth, verified against the code — if they and this skill disagree, they win; tell the
user the skill is stale:

- the generator and its page: `scripts/gen-resource.mjs`, `documentation/en/backend/gen-resource.md`;
- the tutorial: `documentation/en/backend/adding-a-feature.md` (UA twin under `documentation/backend/`);
- living features: `packages/backend/src/app/features/notifications/` (authenticated group,
  `fromResult`), `features/push-subscriptions/` (full CRUD, a public route next to private ones),
  `features/prompts/` (a permission-guarded group).

Code style: 4 spaces, single quotes, no semicolons, 100 columns; Prettier formats everything.

## Step 0: Process (AGENTS.md)

- New work is a `feat-XXX` feature on its own branch from `origin/dev`: the first commit sets its row
  in `feature_list.json` to `in_progress` and adds `feature-state/<feat-id>/progress.md`
  (`docs/agents/workflow.md`). Not on `main` or `dev`.
- A new route, env variable or migration changes public backend behaviour: its page in
  `documentation/backend/` **and** `documentation/en/backend/` changes in the same PR.

## Step 1: Clarify

Ask only what the request does not answer:

1. **Name**: the plural in kebab-case (`bookmarks`, `saved-searches`); the singular if it is not
   the plural without `-s`/`-es`/`-ies` (`--singular`).
2. **Operations** — the generator writes list, get, create, update (`patch`), delete; drop what is
   not wanted.
3. **Access** — the signed-in user's own rows (the generated default), a permission (admin), or public.
4. **Columns** and their bounds; a parent (`noteId` foreign key)?
5. **Transport** — HTTP (generated); WebSocket is added by hand (Step 5).
6. **Can an account claim undo the write?** Then writes run in `withCurrentSession` (Step 4).

## Step 2: Generate

```bash
pnpm gen:resource <name> [--singular <one>]      # make gen-resource ARGS="<name>"
```

It refuses a name whose folder, table, id, contract, path or prefix exists and writes nothing then.
It prints every file it created and edited; read them before changing anything. The derived names
(`demo-items` → table `demo_items`, `DemoItemId`, `:demoItemId`, `demoItemContracts`,
`demoItemRoutes`, `demo-item-service.ts`, …) are in the generator page.

- **The table already exists** in `schema.ts`: the generator refuses. Write the feature by hand in
  the same layout — generate a throwaway feature with another name to copy from, then
  `pnpm gen:resource --remove <that-name>` — and skip the table, id and migration steps.
- Wrong name, or start over: `pnpm gen:resource --remove <name>` (only while not merged: it refuses
  a migration already on `origin/dev`/`origin/main`; an applied migration is never edited).

## Step 3: Shape the generated feature

Change the layers together; each generated test shows what its layer owns.

- **Table** (`packages/backend/src/database/schema.ts`, the block the generator appended): columns,
  bounds, indexes, a parent foreign key (`.references(() => notes.id, { onDelete: 'cascade' })`,
  its id `.$type<NoteId>()`). `timestamp` without time zone (connections run in UTC). Relations, if
  needed, in `database/relations.ts` (`defineRelations`). Then a migration for the change:
  `make db-generate ARGS="--name <change>"` — or, before the feature is committed, `--remove` and
  generate again, then edit the table before anything is migrated. Never edit an applied migration.
- **Row ids** (ADR 0007): declared once in `database/ids.ts` (`defineRowId`, done by the generator);
  outside text becomes an id only through `<One>Id.parse(raw)` (a path, a query) — a cast
  (`as NoteId`) fails `local/no-brand-cast` outside `app/domain` and tests. Repository and service
  methods take the owner first: `(userId, id, data)`.
- **Request schemas** (`packages/shared/src/schemas/<name>/requests.ts`): ArkType from
  `@arktype/type`, bounds equal to the columns, `'+': 'reject'`. A body route that reads nothing uses
  `EmptyFormInputSchema`; a query schema goes into `schemas/query/` and the contract's 2nd type.
- **Response schemas** (`packages/shared/src/responses/<name>.ts`): `type.or(<success>,
CanonicalErrorResponseSchema)`, an allow-list; ids `EntityIdSchema`, dates `IsoDateTimeSchema`.
- **Transformer** (`<one>-transformer.ts` + spec): the only place a row becomes the wire form; it
  names every field (no spread of the row, no `pick` by a list), so a new column stays on the server
  until it is added here and to the response schema. Update its spec with the new fields.
- **Repository** (`<one>-repository.ts`): Drizzle only, no logging, no decisions; every user-owned
  query is scoped by `userId`; methods that may run in a transaction take `executor = db`.
- **Service** (`<one>-service.ts` + spec): expected outcomes are `AppResult` built with
  `#app/services/shared/errors.js` (`notFound`, `badRequest`, `conflict`, `forbidden`, …); database
  failures are not wrapped (they throw → 500, ADR 0004). No `#database/*`, no HTTP. A multi-step
  write that must roll back on `Result.err` uses `withTransactionResult`.
- **Controller** (`<one>-controller.ts`): `(context, userId)` arrow handlers answering
  `AppResult<SuccessValue<Response>>`; params typed with `ParamsOf<Contracts['get']>` so a renamed
  `:id` breaks the build; never imports a repository.
- **Routes** (`routes.ts`): `authenticatedGroup` + `defineAuthenticatedRoute({ contract, schemas,
handler: fromResult(Controller.x), description })`. Per route: `rateLimit`, `maxBodySize` (a body
  over the 100 KB JSON default needs a limit and a row in `upload-limits.spec.ts`), `queryArrays`.
  `session_web`/`csrf_guard` stay explicit per group. An HTTP route names its schemas only here:
  a `contract-schemas` entry for it fails `route-contracts.spec.ts` (that registry is for WS).
  Never `defineRawRoute` in app code; a route outside the web groups fails
  `web-and-api-routes.spec.ts` (only ping, ready and `auth/methods` are).
- **Contract** (`packages/shared/src/contracts/<name>.ts`): schemas imported as types only; a removed
  operation is removed here, in `routes.ts`, the controller, the service and their tests together
  (`route-contracts.spec.ts` checks every contract has exactly one route).
- **index.ts**: what other features may import (`layering.spec.ts` forbids reaching into another
  feature's files).
- **Docs**: replace the generated stub (`documentation/backend/<name>.md` + `en/`) with what the
  resource is; keep the `sidebar:` frontmatter in both.

## Step 4: Variations

- **Admin / permission**: `authenticatedGroup({ …, permissions: ['<permission>'] })`; a new permission
  goes into `PERMISSIONS`/`ROLE_DEFINITIONS` of `shared/src/access/index.ts`; every admin route gets a
  row in `HTTP_ROUTE_PERMISSION` of `app/routes/route-permissions.spec.ts`.
- **Public route**: a plain group with `defineRoute` and `session_web`/`csrf_guard` (see
  `push-subscriptions/routes.ts`), placed before the authenticated group of the same prefix.
- **Account claim must undo the write** (feat-098): the service runs it in
  `withCurrentSession(userId, presentedSessionToken, (tx) => …)` (`#app/services/auth/session-guard.js`);
  the controller passes `presentedSessionTokenOf(context.auth.getPresentedUserToken())`.
- **Uploads**: `multipartContract` + `multipartBodyLimit(...)`, `signedInBeforeBody: true`
  (see `features/avatar`).
- **A navigation route** (redirect, file): `navigationContract`.
- **Periodic work** (a purge, a retention): a scheduler job over a service method — the
  `scheduled-job` skill.

## Step 5: WebSocket routes (if requested)

ADR 0006: contract in `packages/shared/src/contracts/ws.ts` (`wsContract<Body, Response>()('/<prefix>/<event>')`),
schemas in `backend/src/app/routes/contract-schemas/ws.ts` passed to `mergeContractSchemas(...)`,
controller in `backend/src/app/controllers/ws/` (`WsContext`: the user is `context.userData`,
`UserId.of(userData.userId)`; errors via `respondWs`), route in `ws-routes.ts` with
`defineWsRoute` in a group with a `rateLimit` (admin: `ws_can:<permission>`); frontend `callWs`.

## Step 6: Verify (Definition of Done)

```bash
make check          # format, typecheck, lint, layering, route contracts, migration drift, tests
make test-pg        # with PG_TEST_URL: runs <one>-repository.pg.test.ts; record executed/skipped
pnpm docs:build && pnpm docs:verify
```

Golden path by hand: `make db-migrate`, `make dev`, sign in and call the routes (cookies, `Origin`,
`x-csrf-token` from `GET /api/main/init`; recipe in the tutorial). Frontend calls go through
`callApi(<name>Contracts.x, { params, body })` from `@/utils/api-client`. Record the evidence in
`feature-state/<feat-id>/progress.md` and the PR.

## Architecture rules (enforced by `layering.spec.ts`, ESLint and the route tests)

- Inside a feature a file's layer is its suffix (`-repository`, `-transformer`, `-service`,
  `-controller`, `routes.ts`, `index.ts`); layers import downwards only; other features only via
  their `index.ts`.
- Controllers and routes never import repositories; services never import `#database/*`;
  repositories do not log; transformers are pure (a repository row type only).
- No row type (`$inferSelect`, `database/schema` types) in controllers or `shared`; never a
  `bigint` or `Date` in an answer — always through the transformer.
- `shared`: types and schemas only, no Node imports; contracts import schemas as types only.
- Aliases `#app/*`, `#config/*`, `#vendor/*`, `#database/*`, `#drizzle/*`, `#logger`; no runtime
  import cycles.

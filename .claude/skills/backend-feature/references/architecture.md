# Architecture rules of a feature

Read before moving code between layers, features or packages. Enforced by `layering.spec.ts`,
ESLint and the route tests; the page is `documentation/en/backend/architecture.md`.

- Inside a feature a file's layer is its suffix (`-repository`, `-transformer`, `-service`,
  `-controller`, `routes.ts`, `index.ts`); layers import downwards only; other features only via
  their `index.ts`, and that import takes the layer of the file each name comes from: a helper
  (a file with no layer suffix), a repository or a transformer never takes another feature's
  service; the service of its own feature passes what it needs as an argument.
- Controllers and routes never import repositories or the database helpers
  (`#database/transaction.js`, `#database/db-errors.js`, `#database/db-clock.js`, each imported
  by its own path); services never import the database modules (`#database/db.js`,
  `#database/schema.js`, `#database/relations.js`, a module's tables `#database/modules/<name>.js`);
  repositories do not log; transformers are pure (a repository row type only; no service, not
  even as a type, no database module).
- No row type (`$inferSelect`, the types of `#database/schema.js`) in controllers or `shared`;
  never a `bigint` or `Date` in an answer — always through the transformer.
- `shared`: types and schemas only, no Node imports; contracts import schemas as types only. A new
  feature lives in `shared/src/features/<name>/` (its contract and schemas); the features
  written before keep `shared/src/contracts/`, `shared/src/schemas/`, `shared/src/responses/`
  (do not migrate them).
- Aliases `#app/*`, `#config/*`, `#vendor/*`, `#database/*`, `#drizzle/*`, `#logger`; no runtime
  import cycles.
- The feature's code stays in `app/features/<name>/`. Code that several features need goes into a
  domain of `app/shared/<domain>/` (same layer suffixes, no `index.ts`, never an optional module),
  code of an optional module into `app/modules/<name>/`. Nothing of the application goes into
  `vendor/` (the core imports nothing from `app/`; `layering.spec.ts`, "core boundary").

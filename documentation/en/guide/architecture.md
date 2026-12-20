---
sidebar:
    group: guide
    order: 5
---

# Application architecture

How does the app know you are still signed in after a page reload? The browser sends a request with a session cookie. The backend checks the session and the frontend uses the response to decide what to show.

## How the parts fit together

Solid lines show navigation and communication. Dotted lines show which packages import shared code. You do not need to start a server for `shared`.

```mermaid
flowchart TD
    L["Landing page"] -->|Link| F["Frontend in the browser"]
    F <-->|HTTP and WebSocket| B["Backend"]
    B --> P["PostgreSQL · application data"]
    B --> R["Redis · sessions"]
    B --> S["S3 file storage"]
    B --> M["Email and external APIs"]
    C["shared · common code"] -.-> F
    C -.-> B
    C -.-> L
```

- The [landing page](/en/landing/) is the public site. Its sign-in link takes you to the app. The two run on separate origins. Even a different port on the same host counts as a different origin in the browser.
- The [frontend](/en/frontend/architecture) is a Vue application running in the browser. It requests data over HTTP and receives events such as new notifications over a persistent WebSocket connection.
- The [backend](/en/backend/architecture) checks permissions and handles data operations. PostgreSQL stores accounts and notifications, among other records. Redis stores sessions. Only features that use file storage, email or external APIs need those services.
- The [shared package](/en/shared/) contains common types and contracts. For example, the [init contract](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/main.ts) defines the `GET` method, the `/main/init` path and the response type. The default API prefix is `/api`.

## What happens on a page reload

1. In local development, open `http://localhost:5173`. [App.vue](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/App.vue) calls `mainApi.init()`.
2. The browser sends `GET /api/main/init`. The [Vite development server](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/vite.config.ts) forwards the request to the backend on port `3000`. In the standard production deployment the backend serves the built frontend itself.
3. The [backend route](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/routes.ts) checks the session. A valid session returns user data. A `401` response is expected when the server confirms the visitor is signed out.
4. A signed-out visitor opening a protected page goes to the sign-in form. Public pages remain accessible. In a regular signed-in session the frontend opens a WebSocket once it receives the connection URL and token.

## Where to put new code

Start from what you want to add. All backend paths start at `packages/backend/src/`.

| You want to add                                                 | Put it in                                                                                                                                                                                                  | Example                                                                                                               |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| A business domain with its own table and endpoints              | `app/features/<name>/`: repository, service, controller, transformer, `routes.ts`, `index.ts`, tests                                                                                                       | [notifications](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/features/notifications) |
| The request and response types of that domain                   | `packages/shared/src/features/<name>/`: `contract.ts` and `schemas.ts` (`pnpm gen:resource` creates the folder). Older domains use `contracts/` and `schemas/`                                             | [shared contracts](https://github.com/Blazheiko/vibe-template/tree/main/packages/shared/src/contracts)                |
| Code that several features use (users, sessions, audit log)     | `app/shared/<domain>/`                                                                                                                                                                                     | [app/shared](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared)                    |
| A capability the `base` profile can leave out (AI, OAuth, push) | `app/modules/<name>/`; the manifest is [`modules/<name>/module.json`](https://github.com/Blazheiko/vibe-template/tree/main/modules) at the repository root. Base code asks the module through `app/ports/` | [app/modules](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/modules)                  |
| A periodic task (clean-up, retention)                           | `jobs.ts` of a feature, registered in `app/scheduler/jobs/`                                                                                                                                                | [Scheduler](/en/backend/scheduler)                                                                                    |
| Work done once in the background (send an email, retry)         | a job type in `app/queue/jobs/`                                                                                                                                                                            | [Job queue](/en/backend/queue)                                                                                        |
| A mechanism of the server itself (routing, validation, engine)  | `vendor/`. It imports nothing from `app/`; a test enforces that                                                                                                                                            | [Backend architecture](/en/backend/architecture#the-vendor-app-boundary)                                              |
| A page, a component, a store or a Vue helper                    | `packages/frontend/src/`: `views/`, `components/`, `stores/`, `composables/`                                                                                                                               | [Frontend architecture](/en/frontend/architecture#where-to-change-the-code)                                           |

Run `pnpm gen:resource <name>` to generate a feature with its table, migration, shared contract and tests; the [tutorial](/en/backend/adding-a-feature) walks through the result. If you are unsure between `app/features`, `app/shared` and `app/modules`, ask two questions. Does one domain own the code? Then it is a feature. Do several features need it? Then it is `app/shared`. Can a product do without it? Then it is a module.

## Try it in the browser

After [getting started](/en/guide/getting-started), open your browser’s developer tools, select **Network** and filter by `main/init`. Reload the page and check the request method and status. Compare the results before and after signing in. If the request is missing, check that you opened the app on port `5173`. Port `5175` serves the landing page.

Use [Project structure](/en/guide/project-structure) to locate files or follow [the HTTP request to the controller](/en/guide/http-request) to see what happens inside the server.

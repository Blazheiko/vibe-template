---
sidebar:
    group: first-day
    order: 10
    label: '1. Introduction'
---

# Introduction

**vibe-template** is a full-stack TypeScript monorepo template: a Vue 3 frontend, a high-performance backend on uWebSockets.js, and a `shared` package with common contracts (schemas, enums, guards, responses) used on both sides. The repository is organized as a [pnpm](https://pnpm.io/) workspace ([README.md](https://github.com/Blazheiko/vibe-template/blob/main/README.md), [pnpm-workspace.yaml](https://github.com/Blazheiko/vibe-template/blob/main/pnpm-workspace.yaml)).

Follow the [application architecture diagram](/en/guide/architecture) to see what happens between opening a page and receiving a response.

## What it is for

The template is meant for a quick start on production-ready SPA applications: instead of building the same foundation every time, you start from a working application. Some of its features come as **[modules](/en/reference/glossary#module)**: optional parts that a project may leave out ([Modules](/en/backend/modules)). A project made with the `base` [profile](/en/reference/glossary#template-profile) (the set without modules) has none of them; the `full` profile has them all, and a module can be [added later](/en/guide/template-add).

### What the base profile has

- **Authentication** — sign-in via email and phone (SMS), [sessions](/en/reference/glossary#session), protection against [CSRF](/en/reference/glossary#csrf) (a request forged from another site) and [throttling](/en/reference/glossary#throttling) (a limit on the number of sign-in and code attempts). Two-step sign-in: an authenticator app ([TOTP](/en/reference/glossary#totp-authenticator-code)), [passkeys](/en/reference/glossary#passkey) and recovery codes.
- **Response security** — [CSP](/en/reference/glossary#csp) (Content Security Policy: a header that tells the browser where a page may load scripts and styles from) and other security headers, CORS, request limits.
- **Real-time** — a WebSocket layer on uWebSockets.js: live updates, two-way messages and [presence](/en/reference/glossary#presence) (tracking which users are online right now).
- **More** — S3-compatible file storage (local SeaweedFS), transactional email, i18n, a notification center, roles and permissions, an audit log and a type-safe contracts layer.

Ready-made product flows of the base profile: registration and email confirmation, login/logout (including signing out of every device), password change and reset, optional phone authentication, an account page with an avatar and the active sessions, two-step sign-in, the notification center, an admin area (users, who is online, the audit log, roles) and a route map for the external [API Playground](/en/playground/) ([README.md](https://github.com/Blazheiko/vibe-template/blob/main/README.md)).

### What the modules add

The module manifests are in [`modules/`](https://github.com/Blazheiko/vibe-template/tree/main/modules), the profiles in [`modules/profiles.json`](https://github.com/Blazheiko/vibe-template/blob/main/modules/profiles.json).

| Module    | What it adds                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `oauth`   | Sign-in through Google, GitHub, GitLab and Facebook (`auth/oauth/:provider/redirect` and `/callback`)                                                   |
| `pwa`     | [PWA](/en/reference/glossary#pwa) (Progressive Web App: a site installed on a device like an app): the Service Worker, offline start, an "install" item |
| `push`    | Web Push: server-side delivery of notifications to the browser, subscription management; needs `pwa`                                                    |
| `ai`      | Prompts, token accounting and the OpenAI, xAI, Mistral providers                                                                                        |
| `support` | The AI support chat and the knowledge base in the admin area; needs `ai`                                                                                |
| `themes`  | The extra colour palettes                                                                                                                               |
| `sentry`  | Error reports to Sentry from the backend and the frontend                                                                                               |

The terms of this page are collected in the [glossary](/en/reference/glossary).

### Who it is for

- SaaS dashboards and products with accounts, admin panels with real-time activity;
- PWAs with authentication, push and offline mode (the `pwa` and `push` modules);
- applications that need shared frontend and backend contracts from day one;
- **backend-only / API services**: you can remove the `frontend` package, disable static file serving (`SERVE_STATIC=false`) and session/CSRF handling, and use the external [API Playground](/en/playground/) for manual API testing.

Probably overkill for static landing pages, serverless/edge-first applications and projects without authentication, a database and real-time.

## Stack

| Area          | What is used                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------- |
| API           | uWebSockets.js, route validation (arktype), WebSocket                                              |
| DB            | PostgreSQL, Drizzle ORM / drizzle-kit `1.0.0-rc.5` (migrations + seed)                             |
| Auth/security | cookies, CSRF, CORS, throttling, CSP                                                               |
| Frontend      | Vue 3, Pinia, vue-router, vue-i18n, PWA (the `pwa` module), Vitest, Playwright                     |
| Observability | Pino; Sentry (`@sentry/node`, `@sentry/vue`) is the `sentry` module                                |
| Integrations  | S3 / SeaweedFS (`@aws-sdk/client-s3`), nodemailer; web-push and OpenAI / Mistral / xAI are modules |

Sources: [package.json](https://github.com/Blazheiko/vibe-template/blob/main/package.json), [packages/backend/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json), [packages/frontend/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json), [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json).

Requirements: Node.js, pnpm and TypeScript of the versions named on the [Toolchain](/en/reference/toolchain) page.

```mermaid
flowchart LR
  Frontend[Vue 3 SPA / PWA] -->|HTTP + WebSocket| Backend[uWebSockets.js backend]
  Frontend --> Shared[shared]
  Backend --> Shared
  Backend --> Postgres[(PostgreSQL)]
  Backend --> Redis[(Redis)]
  Backend --> S3[S3 / SeaweedFS]
  Backend --> SMTP[SMTP]
  Backend -.->|ai module| AI[AI providers]
  Backend -.->|sentry module| Sentry[Sentry]
```

::: tip Next step
This is the first page of the **"First day"** path (left menu): a step-by-step path from launching locally to creating your own project with [`make new-project`](/en/guide/new-project). Next up is the [Quick start](/en/guide/getting-started): running locally and your first sign-in.
:::

## Other sections

- [Getting started](/en/guide/getting-started)
- [Project structure](/en/guide/project-structure)
- [Backend overview](/en/backend/)
- [Scripts](/en/reference/scripts)

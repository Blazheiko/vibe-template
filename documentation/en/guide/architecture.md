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

## Try it in the browser

After [getting started](/en/guide/getting-started), open your browser’s developer tools, select **Network** and filter by `main/init`. Reload the page and check the request method and status. Compare the results before and after signing in. If the request is missing, check that you opened the app on port `5173`. Port `5175` serves the landing page.

Use [Project structure](/en/guide/project-structure) to locate files or follow [the HTTP request to the controller](/en/guide/http-request) to see what happens inside the server.

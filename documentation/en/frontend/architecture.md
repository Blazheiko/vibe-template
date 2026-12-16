---
sidebar:
    group: packages
    order: 25
---

# Frontend architecture

Imagine opening a notification in a new tab. The list has not loaded yet. How does the app know where to take you? Follow the page as it gets a link from the server and shares the result with the rest of the interface.

## How the app starts

[main.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/main.ts) prepares the interface language, creates the Vue app and installs Pinia, Vue Router and translations. Vue mounts the root component [App.vue](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/App.vue) inside the `#app` element.

`App.vue` requests [session data](/en/guide/architecture). [Vue Router](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/router/index.ts) matches the browser address to a page. For protected pages it waits for initialization to finish. If sign-in is required, the router keeps the destination so the user can return after signing in. The backend checks access to the data itself.

## From browser address to request

```mermaid
flowchart TD
    R["Vue Router · select page"] --> V["NotificationOpenView.vue"]
    V -->|markRead| S["Pinia · notification state"]
    S --> A["notificationsApi.markRead"]
    A --> C["callApi · build request"]
    C --> B["baseApi · send request"]
    B <-->|HTTP| H["Backend"]
```

1. The URL `/notifications/:id/open` opens [NotificationOpenView.vue](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/views/NotificationOpenView.vue). In an actual URL, the notification identifier takes the place of `:id`. The page reads it and calls `store.markRead(id)`.
2. The [Pinia store](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/stores/notifications.ts) holds state that several components share, including the unread count. It calls [notificationsApi.markRead](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/endpoints/notifications.ts).
3. [callApi](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/api-client.ts) fills in the identifier using the [request contract](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/notifications.ts). [baseApi](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/base-api.ts) handles the session and [CSRF token](/en/guide/csrf) and sends `POST /api/notifications/:id/read`.
4. The server returns the unread count and a link if one is available. The store updates its state and the page follows the link. If there is no link, the page opens the notification list.

Notice the two addresses. The path ending in `/open` selects a page in the browser. The request ending in `/read` updates the notification on the server. If the server returns `404`, the page opens the list with `notice=gone`. Other errors use `notice=error`.

## Where to change the code

All paths in this table start at `packages/frontend/src/`.

| Task                                                          | Where to start                                                                                                                                        |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Change a page URL or navigation rule                          | `router/index.ts`                                                                                                                                     |
| Change a page or reuse a piece of the interface               | `views/` for pages, `components/` for individual elements                                                                                             |
| Share state across pages                                      | `stores/` for Pinia stores                                                                                                                            |
| Reuse Vue logic such as language selection                    | `composables/` for functions such as [useLocale](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/useLocale.ts) |
| Add an HTTP API call                                          | Find the [contract](/en/shared/) and use `callApi` in `src/endpoints/<domain>.ts`                                                                     |
| Add a screen over a generated resource                        | `pnpm gen:screen <name>` after `pnpm gen:resource <name>`: [Adding a screen](/en/frontend/adding-a-screen)                                            |
| Add or change interface text                                  | `locales/` (`en.ts`, `uk.ts`, `pl.ts`)                                                                                                                |
| Add an optional feature that the `base` profile can leave out | `modules/<name>/`, for example `modules/push`                                                                                                         |

## The API layer

All HTTP calls go through two files in `utils/`. [api-client.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/api-client.ts) turns a shared contract into a typed call: it fills in the path parameters, and TypeScript checks the types of the query, the body and the response at compile time. The contract is only a method and a path at run time, so no schema enters the bundle. [base-api.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/base-api.ts) sends the request. It also handles the [CSRF token](/en/guide/csrf), session renewal, a stale `401` response, a change of account and request cancellation. A component never calls `fetch` itself. `src/endpoints/` groups the calls by domain for the stores and views.

These cases interact, so change `base-api.ts` carefully and keep its public functions as they are. Its tests sit in `utils/__tests__/`: [session renewal](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/__tests__/base-api-session-renewal.spec.ts), [CSRF](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/__tests__/base-api-csrf.spec.ts) and [staff MFA](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/__tests__/base-api-staff-mfa.spec.ts). Run `make test PKG=frontend` after a change.

Today `views/`, `components/` and `stores/` are grouped by kind of file. When your product has many business domains, put the views, components and store of a new domain together. You do not need to move the existing code.

**Try it yourself.** If you have a notification, open the **Network** tab in your browser’s developer tools and open the notification. Find the request ending in `/read`. Compare the `unreadCount` field in the response with the counter in the interface. If you have no notifications, follow the same path in the code starting at `store.markRead(id)`.

Continue with the [frontend overview](/en/frontend/) or [backend architecture](/en/backend/architecture).

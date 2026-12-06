/// <reference types="vite/client" />
import type { Permission } from 'shared/access'
import 'vue-router'

declare module '*.vue' {
    import type { DefineComponent } from 'vue'
    const component: DefineComponent<object, object, unknown>
    export default component
}

declare module 'vue-router' {
    interface RouteMeta {
        requiresAuth?: boolean
        /** feat-284: open without a session; App.vue sends nobody from it to /login. */
        public?: boolean
        /**
         * feat-350 (Р3): the page scrolls its own areas (the support chat, the admin area) instead
         * of the window. The template gives it the height under the header and keeps the window
         * still, does not restore its position on Back/Forward or anchors (`scrollBehavior` returns
         * `false`) and locks it behind a modal; the page restores its areas if it needs to and lifts
         * their height limit in its own `@media print`. Every other page scrolls in the window.
         */
        ownScroll?: boolean
        /** feat-295 (Р4): no header — only the sign-in page (`/`, `/login`, `/register`). */
        hideHeader?: boolean
        authModal?: 'login' | 'register'
        /** feat-240: the admin area, for a role with at least one admin permission. */
        requiresStaff?: boolean
        /** feat-240: the permission an admin page needs (views/admin/admin-pages.ts). */
        permission?: Permission
    }
}

declare global {
    // An undeclared VITE_* variable is a type error (code-issues item 61).
    interface ViteTypeOptions {
        strictImportMetaEnv: unknown
    }

    // Every VITE_* the app reads (code-issues item 61); values are build-time strings.
    interface ImportMetaEnv {
        /** API origin; empty — same origin (Vite proxy in dev). */
        readonly VITE_BASE_URL?: string
        /** Set by vite.config.ts from the backend API_PATH_PREFIX (default `api`), not by hand. */
        readonly VITE_API_PATH_PREFIX?: string
        /** `'true'` enables sign-in and registration by phone. */
        readonly VITE_AUTH_PHONE_ENABLED?: string
        readonly VITE_SENTRY_ENABLED?: string
        readonly VITE_SENTRY_DSN?: string
        readonly VITE_SENTRY_ENVIRONMENT?: string
        readonly VITE_SENTRY_RELEASE?: string
        readonly VITE_SENTRY_TRACES_SAMPLE_RATE?: string
        readonly VITE_SENTRY_REPLAYS_SESSION_SAMPLE_RATE?: string
        readonly VITE_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE?: string
        /** feat-280: the e2e Sentry build only; see utils/e2e-mount-error.ts. */
        readonly VITE_E2E_SENTRY_MOUNT_ERROR?: string
        /** feat-350: the mock e2e build only; adds the scroll fixture route (router/index.ts). */
        readonly VITE_E2E_SCROLL_FIXTURE?: string
    }

    interface ImportMeta {
        readonly env: ImportMetaEnv
    }

    const BUILD_TIMESTAMP: string
}

export {}

// Types of generate-pwa-images.mjs for the TypeScript tests (src/__tests__/pwa-images.spec.ts).

export interface PwaImage {
    /** The PNG, relative to public/. */
    readonly file: string
    /** Its SVG source, relative to public/. */
    readonly source: string
    readonly width: number
    readonly height: number
}

export const PWA_IMAGES: readonly PwaImage[]

export function sizedSvg(svg: string, width: number, height: number): string

export function renderPng(svg: string, width: number, height: number): Buffer

#!/usr/bin/env node
// feat-294: renders the PNG icons and splash screens of the PWA from their SVG sources in
// public/. The SVGs hold the colours of the default palette (checked by role against styles.css
// in src/__tests__/palette-consistency.spec.ts); after changing them, run this script
// (`make pwa-images` or `pnpm --filter frontend generate:pwa-images`) and commit the PNGs;
// src/__tests__/pwa-images.spec.ts samples their pixels against the palette.
//
//   node scripts/generate-pwa-images.mjs           write every PNG
//   node scripts/generate-pwa-images.mjs --list    print the targets, write nothing
import { readFileSync, writeFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

const PUBLIC = new URL('../public/', import.meta.url)

/** Each PNG: its SVG source and its size. Splash screens crop the source to fill (`slice`). */
export const PWA_IMAGES = [
    ...[120, 152, 167].map((size) => ({
        file: `icons/apple-touch-icon-${size}x${size}.png`,
        source: 'icons/icon.svg',
        width: size,
        height: size,
    })),
    { file: 'icons/apple-touch-icon.png', source: 'icons/icon.svg', width: 180, height: 180 },
    ...[192, 512].map((size) => ({
        file: `icons/icon_${size}x${size}.png`,
        source: 'icons/icon.svg',
        width: size,
        height: size,
    })),
    ...[192, 512].map((size) => ({
        file: `icons/icon_maskable_${size}x${size}.png`,
        source: 'icons/icon-maskable.svg',
        width: size,
        height: size,
    })),
    { file: 'icons/badge-72.png', source: 'icons/badge.svg', width: 72, height: 72 },
    ...[
        ['splash/apple-splash-1290x2796.png', 1290, 2796],
        ['splash/apple-splash-1179x2556.png', 1179, 2556],
        ['splash/apple-splash-1170x2532.png', 1170, 2532],
        ['splash/splash-1080x2400.png', 1080, 2400],
    ].map(([file, width, height]) => ({ file, source: 'splash/splash.svg', width, height })),
]

/** The SVG with its root sized to the target; the viewBox is scaled to cover it, centred. */
export function sizedSvg(svg, width, height) {
    return svg.replace(/<svg\b[^>]*>/, (root) => {
        const attributes = root
            .replace(/\s(width|height|preserveAspectRatio)="[^"]*"/g, '')
            .replace(/\s*>$/, '')
        return `${attributes} width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice">`
    })
}

export function renderPng(svg, width, height) {
    const resvg = new Resvg(sizedSvg(svg, width, height), {
        fitTo: { mode: 'original' },
        font: { loadSystemFonts: true, defaultFontFamily: 'Arial' },
    })
    const image = resvg.render()
    if (image.width !== width || image.height !== height) {
        throw new Error(`rendered ${image.width}x${image.height}, expected ${width}x${height}`)
    }
    return image.asPng()
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const listOnly = process.argv.includes('--list')
    for (const image of PWA_IMAGES) {
        console.log(`${image.file} (${image.width}x${image.height}) <- ${image.source}`)
        if (listOnly) continue
        const svg = readFileSync(new URL(image.source, PUBLIC), 'utf8')
        writeFileSync(new URL(image.file, PUBLIC), renderPng(svg, image.width, image.height))
    }
}

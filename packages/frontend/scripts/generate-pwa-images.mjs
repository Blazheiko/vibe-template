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
import { crc32, deflateSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'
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

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

const pngChunk = (type, data) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
}

const paeth = (a, b, c) => {
    const p = a + b - c
    const pa = Math.abs(p - a)
    const pb = Math.abs(p - b)
    const pc = Math.abs(p - c)
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/**
 * Lossless 8-bit PNG of RGBA pixels, smaller than resvg's own: RGB when every pixel is opaque,
 * the PNG filter chosen per row (least sum of absolute differences), zlib level 9. On the
 * gradient splash screens this is ~2.7x smaller (feat-305: 1.4 MB -> 0.52 MB for all images).
 */
export function encodePng(rgba, width, height) {
    let opaque = true
    for (let i = 3; i < rgba.length; i += 4) {
        if (rgba[i] !== 255) {
            opaque = false
            break
        }
    }
    const bpp = opaque ? 3 : 4
    const stride = width * bpp
    const raw = Buffer.alloc((stride + 1) * height)
    let previous = Buffer.alloc(stride)
    const candidate = Buffer.alloc(stride + 1)
    for (let y = 0; y < height; y++) {
        const line = Buffer.alloc(stride)
        for (let x = 0; x < width; x++) {
            for (let c = 0; c < bpp; c++) line[x * bpp + c] = rgba[(y * width + x) * 4 + c]
        }
        let bestSum = Infinity
        for (let filter = 0; filter < 5; filter++) {
            candidate[0] = filter
            let sum = 0
            for (let i = 0; i < stride; i++) {
                const a = i >= bpp ? line[i - bpp] : 0
                const b = previous[i]
                const c = i >= bpp ? previous[i - bpp] : 0
                const predictor = [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter]
                const value = (line[i] - predictor) & 0xff
                candidate[i + 1] = value
                sum += value < 128 ? value : 256 - value
            }
            if (sum < bestSum) {
                bestSum = sum
                candidate.copy(raw, y * (stride + 1))
            }
        }
        previous = line
    }
    const header = Buffer.alloc(13)
    header.writeUInt32BE(width, 0)
    header.writeUInt32BE(height, 4)
    header[8] = 8 // bit depth
    header[9] = opaque ? 2 : 6 // RGB : RGBA
    return Buffer.concat([
        PNG_SIGNATURE,
        pngChunk('IHDR', header),
        pngChunk('IDAT', deflateSync(raw, { level: 9 })),
        pngChunk('IEND', Buffer.alloc(0)),
    ])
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
    return encodePng(image.pixels, width, height)
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const listOnly = process.argv.includes('--list')
    for (const image of PWA_IMAGES) {
        console.log(`${image.file} (${image.width}x${image.height}) <- ${image.source}`)
        if (listOnly) continue
        const svg = readFileSync(new URL(image.source, PUBLIC), 'utf8')
        writeFileSync(new URL(image.file, PUBLIC), renderPng(svg, image.width, image.height))
    }
}

// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { DEFAULT_COLOR_THEME } from 'shared/enums'

import { hexToRgb, readPalettes } from '../../vite.palette'
import { readPng, type Png } from './png'

/**
 * feat-294 (Р3): the PNG icons and splash screens are rendered from the SVG sources by
 * scripts/generate-pwa-images.mjs. This test samples their pixels at known points against the
 * default palette of styles.css (±2 per channel), so SVGs changed without regenerating the PNGs,
 * or a palette changed without both, fail here. Store screenshots (public/screenshots) are
 * illustrations and are not checked.
 */

const { light, dark } = readPalettes()
const START = hexToRgb(dark[DEFAULT_COLOR_THEME]['--accent-color'])
const END = hexToRgb(light[DEFAULT_COLOR_THEME]['--accent-hover'])
const ACCENT = hexToRgb(light[DEFAULT_COLOR_THEME]['--accent-color'])
const WHITE: Rgb = [255, 255, 255]

const png = (file: string): Png => readPng(new URL(`../../public/${file}`, import.meta.url))

/** The diagonal gradient of the sources (x1=0 y1=0 x2=1 y2=1) at a point of its box (0…1). */
const gradient = (u: number, v: number): Rgb => {
    const t = (u + v) / 2
    return [0, 1, 2].map((i) => Math.round(START[i] + (END[i] - START[i]) * t)) as Rgb
}

type Rgb = [number, number, number]

/** `null` when the pixel is opaque and within ±2 per channel of `rgb`, else what differs. */
const mismatch = (image: Png, [x, y]: [number, number], rgb: Rgb): string | null => {
    const [r, g, b, a] = image.pixel(x, y)
    const close = a === 255 && [r, g, b].every((value, i) => Math.abs(value - rgb[i]) <= 2)
    return close ? null : `pixel ${x},${y}: rgba(${r}, ${g}, ${b}, ${a}) vs rgb(${rgb.join(', ')})`
}

const ICONS = [
    ['icons/apple-touch-icon-120x120.png', 120],
    ['icons/apple-touch-icon-152x152.png', 152],
    ['icons/apple-touch-icon-167x167.png', 167],
    ['icons/apple-touch-icon.png', 180],
    ['icons/icon_192x192.png', 192],
    ['icons/icon_512x512.png', 512],
    ['icons/icon_maskable_192x192.png', 192],
    ['icons/icon_maskable_512x512.png', 512],
] as const

describe.each(ICONS)('%s', (file, size) => {
    const image = png(file)

    it('has its size', () => {
        expect([image.width, image.height]).toEqual([size, size])
    })

    it('the background is the gradient from the dark --accent-color to --accent-hover', () => {
        // Left of the mark, away from the rounded corners: x = 8%, y = 50% and 30%.
        const points = [0.5, 0.3].map((fy) => [Math.floor(size * 0.08), Math.floor(size * fy)])
        const wrong = points.map(([x = 0, y = 0]) =>
            mismatch(image, [x, y], gradient((x + 0.5) / size, (y + 0.5) / size)),
        )
        expect(wrong).toEqual([null, null])
    })

    it('the mark is white', () => {
        // The stem of "b" at (296, 254) of 512; the maskable source scales the mark to 62%
        // around the centre.
        const point: [number, number] = file.includes('maskable')
            ? [Math.floor(size * (0.5 + ((296 - 256) / 512) * 0.62)), Math.floor(size * 0.5)]
            : [Math.floor((size * 296) / 512), Math.floor((size * 254) / 512)]
        expect(mismatch(image, point, WHITE)).toBeNull()
    })
})

const SPLASHES = [
    ['splash/apple-splash-1290x2796.png', 1290, 2796],
    ['splash/apple-splash-1179x2556.png', 1179, 2556],
    ['splash/apple-splash-1170x2532.png', 1170, 2532],
    ['splash/splash-1080x2400.png', 1080, 2400],
] as const

describe.each(SPLASHES)('%s', (file, width, height) => {
    const image = png(file)
    // splash.svg is 1290x2796, scaled to cover the target and centred (generate-pwa-images.mjs).
    const scale = Math.max(width / 1290, height / 2796)
    const toPixel = (x: number, y: number): [number, number] => [
        Math.floor((width - 1290 * scale) / 2 + x * scale),
        Math.floor((height - 2796 * scale) / 2 + y * scale),
    ]

    it('has its size', () => {
        expect([image.width, image.height]).toEqual([width, height])
    })

    it('the background is the gradient from the dark --accent-color to --accent-hover', () => {
        const points = [
            [80, 1400],
            [645, 2200],
        ] as const
        const wrong = points.map(([sx, sy]) =>
            mismatch(image, toPixel(sx, sy), gradient(sx / 1290, sy / 2796)),
        )
        expect(wrong).toEqual([null, null])
    })

    it('the mark on the white tile is --accent-color', () => {
        // The stem of "b" (296, 250 of the 512 mark) inside the tile at 425,1080, scale 0.859375.
        const mark = toPixel(425 + 296 * 0.859375, 1080 + 254 * 0.859375)
        expect(mismatch(image, mark, ACCENT)).toBeNull()
        expect(mismatch(image, toPixel(445, 1300), WHITE)).toBeNull()
    })
})

import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

/**
 * A minimal PNG reader for the tests (feat-294): 8-bit, non-interlaced, greyscale, RGB, grey+alpha
 * or RGBA, which is what scripts/generate-pwa-images.mjs writes. Node's zlib only, no dependency.
 */
export interface Png {
    readonly width: number
    readonly height: number
    /** `[r, g, b, a]` of the pixel at column `x`, row `y`. */
    pixel(x: number, y: number): [number, number, number, number]
}

const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 4: 2, 6: 4 }

const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c
    const pa = Math.abs(p - a)
    const pb = Math.abs(p - b)
    const pc = Math.abs(p - c)
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

export function decodePng(bytes: Buffer): Png {
    if (bytes.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG')
    let offset = 8
    let width = 0
    let height = 0
    let colorType = 0
    const data: Buffer[] = []
    while (offset < bytes.length) {
        const length = bytes.readUInt32BE(offset)
        const type = bytes.toString('ascii', offset + 4, offset + 8)
        const chunk = bytes.subarray(offset + 8, offset + 8 + length)
        if (type === 'IHDR') {
            width = chunk.readUInt32BE(0)
            height = chunk.readUInt32BE(4)
            const depth = chunk[8]
            colorType = chunk[9] ?? -1
            if (depth !== 8 || chunk[12] !== 0 || CHANNELS[colorType] === undefined) {
                throw new Error(`unsupported PNG: depth ${depth}, colour type ${colorType}`)
            }
        } else if (type === 'IDAT') {
            data.push(chunk)
        }
        offset += 12 + length
    }
    const channels = CHANNELS[colorType]
    if (channels === undefined) throw new Error('PNG without an IHDR chunk')
    const stride = width * channels
    const raw = inflateSync(Buffer.concat(data))
    const pixels = Buffer.alloc(stride * height)
    /** A byte the loops below never read past the end of; a short buffer is a broken PNG. */
    const byte = (buffer: Buffer, index: number): number => {
        const value = buffer[index]
        if (value === undefined) throw new Error(`truncated PNG data at byte ${index}`)
        return value
    }
    for (let y = 0; y < height; y++) {
        const filter = byte(raw, y * (stride + 1))
        if (filter > 4) throw new Error(`unknown PNG filter ${filter}`)
        const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
        for (let i = 0; i < stride; i++) {
            const left = i >= channels ? byte(pixels, y * stride + i - channels) : 0
            const up = y > 0 ? byte(pixels, (y - 1) * stride + i) : 0
            const upLeft =
                y > 0 && i >= channels ? byte(pixels, (y - 1) * stride + i - channels) : 0
            const predictor = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter] ?? 0
            pixels[y * stride + i] = (byte(line, i) + predictor) & 0xff
        }
    }
    return {
        width,
        height,
        pixel(x, y) {
            const at = (Math.round(y) * width + Math.round(x)) * channels
            const v = (k: number): number => byte(pixels, at + k)
            if (channels === 1) return [v(0), v(0), v(0), 255]
            if (channels === 2) return [v(0), v(0), v(0), v(1)]
            if (channels === 3) return [v(0), v(1), v(2), 255]
            return [v(0), v(1), v(2), v(3)]
        },
    }
}

export const readPng = (url: URL): Png => decodePng(readFileSync(url))

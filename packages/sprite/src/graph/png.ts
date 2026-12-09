import { SpriteFileError } from '#sprite/errors'
import {
  // eslint-disable-next-line @open-pencil/structure/no-mixed-case-acronym-identifiers -- Upstream export spelling.
  convertIndexedToRgb as convertIndexedToRGB,
  decode,
  encode,
  // eslint-disable-next-line @open-pencil/structure/no-mixed-case-acronym-identifiers -- Upstream export spelling.
  type DecodedPng as DecodedPNG
} from 'fast-png'

/** Pixels four bytes each, red, green, blue, alpha, row by row. */
export interface RGBAImage {
  width: number
  height: number
  pixels: Uint8Array
}

/** A cel's image as the document keeps it: an 8-bit RGBA PNG, which keeps every pixel exactly. */
export function encodeRGBAPNG(image: RGBAImage): Uint8Array {
  return encode({
    width: image.width,
    height: image.height,
    data: image.pixels,
    channels: 4,
    depth: 8
  })
}

/** A cel's palette indices as the document keeps them: an 8-bit grayscale PNG, one index each. */
export function encodeIndexPNG(width: number, height: number, indices: Uint8Array): Uint8Array {
  return encode({ width, height, data: indices, channels: 1, depth: 8 })
}

/** Where red, green, blue, and alpha are in a pixel of each channel count; null is opaque. */
const CHANNEL_OFFSETS: Readonly<Partial<Record<number, readonly (number | null)[]>>> = {
  1: [0, 0, 0, null],
  2: [0, 0, 0, 1],
  3: [0, 1, 2, null],
  4: [0, 1, 2, 3]
}

function decodePNG(bytes: Uint8Array): DecodedPNG {
  try {
    return decode(bytes)
  } catch {
    throw new SpriteFileError('A cel image is not a PNG the sprite can read')
  }
}

/** Any PNG as 8-bit RGBA, as a cel image a person or another tool put in the document may be. */
export function decodeRGBAPNG(bytes: Uint8Array): RGBAImage {
  const png = decodePNG(bytes)
  const count = png.width * png.height
  const pixels = new Uint8Array(count * 4)
  if (png.palette) {
    const colors = convertIndexedToRGB(png)
    const channels = png.palette[0]?.length ?? 3
    for (let pixel = 0; pixel < count; pixel++) {
      const from = pixel * channels
      pixels.set(colors.subarray(from, from + 3), pixel * 4)
      pixels[pixel * 4 + 3] = channels === 4 ? (colors[from + 3] ?? 255) : 255
    }
    return { width: png.width, height: png.height, pixels }
  }
  if (png.depth !== 8 && png.depth !== 16) {
    throw new SpriteFileError(`Unsupported PNG bit depth: ${png.depth}`)
  }
  const shift = png.depth === 16 ? 8 : 0
  const { data, channels } = png
  const offsets = CHANNEL_OFFSETS[channels]
  if (!offsets) throw new SpriteFileError(`Unsupported PNG channel count: ${channels}`)
  for (let pixel = 0; pixel < count; pixel++) {
    const from = pixel * channels
    offsets.forEach((offset, channel) => {
      pixels[pixel * 4 + channel] = offset === null ? 255 : (data[from + offset] ?? 0) >> shift
    })
  }
  return { width: png.width, height: png.height, pixels }
}

/** A cel's palette indices back from the grayscale PNG that keeps them. */
export function decodeIndexPNG(bytes: Uint8Array): {
  width: number
  height: number
  indices: Uint8Array
} {
  const { width, height, pixels } = decodeRGBAPNG(bytes)
  const indices = new Uint8Array(width * height)
  for (let pixel = 0; pixel < indices.length; pixel++) indices[pixel] = pixels[pixel * 4] ?? 0
  return { width, height, indices }
}

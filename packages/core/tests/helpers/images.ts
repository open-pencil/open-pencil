import type { CanvasKit } from '@open-pencil/canvaskit'
import type { Fill } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

export const LEFT_COLOUR = [250, 245, 230] as const
export const RIGHT_COLOUR = [40, 90, 200] as const

const KNUTH_MULTIPLICATIVE_HASH = 2654435761

export interface TestImage {
  width: number
  height: number
  pixels: Uint8Array<ArrayBuffer>
}

export function rgbaInfo(ck: CanvasKit, width: number, height: number) {
  return {
    width,
    height,
    alphaType: ck.AlphaType.Unpremul,
    colorType: ck.ColorType.RGBA_8888,
    colorSpace: ck.ColorSpace.SRGB
  }
}

export function twoColourImage(size: number): TestImage {
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      pixels.set([...(x < size / 2 ? LEFT_COLOUR : RIGHT_COLOUR), 255], (y * size + x) * 4)
    }
  }
  return { width: size, height: size, pixels }
}

export function stripesImage(size: number): TestImage {
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      pixels.set([...(x % 2 === 0 ? LEFT_COLOUR : RIGHT_COLOUR), 255], (y * size + x) * 4)
    }
  }
  return { width: size, height: size, pixels }
}

/** How much of image pixel `source` the output pixel `output` covers, scaled by `scale`. */
function overlap(output: number, source: number, scale: number): number {
  return Math.max(0, Math.min(output + 1, (source + 1) * scale) - Math.max(output, source * scale))
}

/**
 * The largest difference, in any channel, between `output` and `image` drawn upright at
 * `width` × `height` with each output pixel the average of the image pixels it covers, as
 * Figma draws an image it enlarges.
 */
export function largestCoverageError(
  output: Uint8Array,
  image: TestImage,
  width: number,
  height: number
): number {
  const scaleX = width / image.width
  const scaleY = height / image.height
  let largest = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const expected = [0, 0, 0, 0]
      for (let row = 0; row < image.height; row++) {
        const rowShare = overlap(y, row, scaleY)
        if (rowShare === 0) {
          continue
        }
        for (let column = 0; column < image.width; column++) {
          const share = rowShare * overlap(x, column, scaleX)
          const from = (row * image.width + column) * 4
          for (let channel = 0; channel < 4; channel++) {
            expected[channel] += share * image.pixels[from + channel]
          }
        }
      }
      const at = (y * width + x) * 4
      for (let channel = 0; channel < 4; channel++) {
        largest = Math.max(largest, Math.abs(output[at + channel] - expected[channel]))
      }
    }
  }
  return largest
}

export function noiseImage(width: number, height: number): TestImage {
  const pixels = new Uint8Array(width * height * 4)
  for (let index = 0; index < pixels.length; index++) {
    pixels[index] = index % 4 === 3 ? 255 : Math.imul(index + 1, KNUTH_MULTIPLICATIVE_HASH) >>> 24
  }
  return { width, height, pixels }
}

export function encodeImage(ck: CanvasKit, image: TestImage): Uint8Array {
  const decoded = expectDefined(
    ck.MakeImage(rgbaInfo(ck, image.width, image.height), image.pixels, image.width * 4),
    'test image'
  )
  try {
    return expectDefined(decoded.encodeToBytes(ck.ImageFormat.PNG, 100), 'test PNG')
  } finally {
    decoded.delete()
  }
}

export function imageFill(imageHash: string, fill: Partial<Fill> = {}): Fill {
  return {
    type: 'IMAGE',
    color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: 1,
    visible: true,
    imageHash,
    imageScaleMode: 'FILL',
    ...fill
  }
}

function colourKey(pixels: Uint8Array, offset: number): number {
  return (pixels[offset] << 16) | (pixels[offset + 1] << 8) | pixels[offset + 2]
}

export function shareOfImageColours(output: Uint8Array, image: TestImage): number {
  const colours = new Set<number>()
  for (let offset = 0; offset < image.pixels.length; offset += 4) {
    colours.add(colourKey(image.pixels, offset))
  }
  let opaque = 0
  let matching = 0
  for (let offset = 0; offset < output.length; offset += 4) {
    if (output[offset + 3] !== 255) {
      continue
    }
    opaque++
    matching += colours.has(colourKey(output, offset)) ? 1 : 0
  }
  if (opaque === 0) {
    throw new Error('the output has no opaque pixel to compare with the image')
  }
  return matching / opaque
}

/** A PNG's signature and header for an 8-bit RGBA image: all a reader of its size needs. */
export function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33)
  const view = new DataView(bytes.buffer)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  view.setUint32(8, 13)
  bytes.set([0x49, 0x48, 0x44, 0x52], 12)
  view.setUint32(16, width)
  view.setUint32(20, height)
  bytes.set([8, 6], 24)
  return bytes
}

import { afterEach, describe, expect, mock, test } from 'bun:test'

import { createImagePreviewDecoder } from '#vue/canvas/surface/image-preview'

const STUBBED = ['ImageDecoder', 'createImageBitmap', 'OffscreenCanvas'] as const
const originals = STUBBED.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])

/** JPEG headers: Exif orientation when given, else JFIF, then a frame of `width` × `height`. */
function jpeg(width: number, height: number, orientation?: number): Uint8Array {
  // prettier-ignore
  const app =
    orientation === undefined
      ? [
          0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, // APP0 "JFIF"
          0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00
        ]
      : [
          0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // APP1 "Exif"
          0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01, // big-endian, one entry
          0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00,
          0x00, 0x00, 0x00, 0x00
        ]
  // prettier-ignore
  return new Uint8Array([
    0xff, 0xd8,
    ...app,
    0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, // SOF0
    0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    0xff, 0xd9
  ])
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

interface Stubs {
  decoderRequests: Array<{ desiredWidth?: number; desiredHeight?: number }>
  wholeDecodes: number
  drawn: Array<{ width: number; height: number }>
}

/**
 * Browser decoding stubbed: the scaled decoder decodes near the size asked when it honours it,
 * else whole, and createImageBitmap decodes whole at `whole`.
 */
function stubBrowser(
  whole: { width: number; height: number },
  honoursSize: boolean,
  rejects = false
): Stubs {
  const stubs: Stubs = { decoderRequests: [], wholeDecodes: 0, drawn: [] }
  class ImageDecoderStub {
    constructor(private readonly init: { desiredWidth?: number; desiredHeight?: number }) {
      stubs.decoderRequests.push(init)
    }
    decode() {
      if (rejects) return Promise.reject(new DOMException('Unsupported JPEG', 'EncodingError'))
      // WebKit's decoder decodes whole, and reports the frame turned as Exif shows it.
      const image = honoursSize
        ? {
            codedWidth: (this.init.desiredWidth ?? 0) * 4,
            codedHeight: (this.init.desiredHeight ?? 0) * 4
          }
        : { codedWidth: whole.width, codedHeight: whole.height }
      return Promise.resolve({ image: { ...image, close: mock() } })
    }
    close = mock()
  }
  class OffscreenCanvasStub {
    constructor(
      readonly width: number,
      readonly height: number
    ) {
      stubs.drawn.push({ width, height })
    }
    getContext() {
      return { drawImage: mock() }
    }
    convertToBlob() {
      return Promise.resolve(new Blob([new Uint8Array([1])]))
    }
  }
  const values = {
    ImageDecoder: ImageDecoderStub,
    createImageBitmap: () => {
      stubs.wholeDecodes++
      return Promise.resolve({ ...whole, close: mock() })
    },
    OffscreenCanvas: OffscreenCanvasStub
  }
  for (const name of STUBBED) {
    Object.defineProperty(globalThis, name, { value: values[name], configurable: true })
  }
  return stubs
}

afterEach(() => {
  for (const [name, descriptor] of originals) {
    if (typeof name !== 'string') continue
    if (descriptor && typeof descriptor === 'object')
      Object.defineProperty(globalThis, name, descriptor)
    else Reflect.deleteProperty(globalThis, name)
  }
})

describe('image preview decoder', () => {
  test('decodes a large JPEG at the preview size, turned as Exif shows it', async () => {
    const stubs = stubBrowser({ width: 3000, height: 4000 }, true)
    const decoder = createImagePreviewDecoder()
    // Stored landscape and turned a quarter by orientation 6, so it shows as portrait.
    const preview = await decoder.decode(jpeg(4000, 3000, 6), 128)

    expect(stubs.decoderRequests).toEqual([
      expect.objectContaining({ desiredWidth: 128, desiredHeight: 96 })
    ])
    expect(stubs.wholeDecodes).toBe(0)
    expect(preview).toMatchObject({ originalWidth: 3000, originalHeight: 4000 })
    expect(stubs.drawn).toEqual([{ width: 96, height: 128 }])
  })

  test('decodes whole once the engine ignores the size asked, and from then on', async () => {
    const stubs = stubBrowser({ width: 3000, height: 4000 }, false)
    const decoder = createImagePreviewDecoder()
    await decoder.decode(jpeg(4000, 3000, 6), 128)
    const preview = await decoder.decode(jpeg(4000, 3000, 6), 128)

    expect(stubs.decoderRequests).toHaveLength(1)
    expect(stubs.wholeDecodes).toBe(2)
    expect(preview).toMatchObject({ originalWidth: 3000, originalHeight: 4000 })
    expect(stubs.drawn.at(-1)).toEqual({ width: 96, height: 128 })
  })

  test('decodes a JPEG the scaled decoder rejects whole, and keeps asking it for the next', async () => {
    const stubs = stubBrowser({ width: 4000, height: 3000 }, true, true)
    const decoder = createImagePreviewDecoder()
    const preview = await decoder.decode(jpeg(4000, 3000), 128)
    await decoder.decode(jpeg(4000, 3000), 128)

    expect(preview).toMatchObject({ originalWidth: 4000, originalHeight: 3000 })
    expect(stubs.decoderRequests).toHaveLength(2)
    expect(stubs.wholeDecodes).toBe(2)
  })

  test('decodes other formats and JPEGs within the edge whole', async () => {
    const stubs = stubBrowser({ width: 100, height: 50 }, true)
    const decoder = createImagePreviewDecoder()
    await decoder.decode(PNG, 128)
    await decoder.decode(jpeg(100, 50), 128)

    expect(stubs.decoderRequests).toHaveLength(0)
    expect(stubs.wholeDecodes).toBe(2)
  })
})

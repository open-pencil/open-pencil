import { describe, expect, test } from 'bun:test'

import { fromUint8Array, toUint8Array } from 'js-base64'

import type { Fill } from '@open-pencil/scene-graph'
import {
  cropImageTransform,
  computeImageHash,
  coverImageTransform,
  imageDataURL,
  imageHeader,
  imageMimeType,
  imageSize,
  imageTransformMetrics,
  imageFillMatrix,
  isSVGFile,
  parseDataURL,
  svgDataURL
} from '@open-pencil/scene-graph/images'
import Matrix from '@open-pencil/scene-graph/matrix'

describe('computeImageHash', () => {
  test('names bytes by their SHA-1, as Figma names images', () => {
    expect(computeImageHash(new TextEncoder().encode('abc'))).toBe(
      'a9993e364706816aba3e25717850c26c9cd0d89d'
    )
    expect(computeImageHash(new Uint8Array())).toBe('da39a3ee5e6b4b0d3255bfef95601890afd80709')
  })
})

describe('coverImageTransform', () => {
  test('crops the image to cover the layer, centred, as Figma starts a crop', () => {
    // Measured in Figma: a 412 × 364 image cropped on a 160 × 120 layer.
    const crop = coverImageTransform(160, 120, 412, 364)
    expect(crop.m00).toBeCloseTo(1)
    expect(crop.m02).toBeCloseTo(0)
    expect(crop.m11).toBeCloseTo(0.848901093006134)
    expect(crop.m12).toBeCloseTo(0.07554945349693298)
    const tall = coverImageTransform(100, 300, 200, 200)
    expect([tall.m00, tall.m02, tall.m11, tall.m12].map((v) => Math.round(v * 1000))).toEqual([
      333, 333, 1000, 0
    ])
  })
})

describe('cropImageTransform', () => {
  test.each([
    ['FILL', 0],
    ['FIT', 0],
    ['FILL', 90],
    ['FIT', 90]
  ] as const)('keeps a %s image turned %d° in the same place', (mode, imageRotation) => {
    const fill: Fill = {
      type: 'IMAGE',
      color: { r: 0, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true,
      imageHash: 'photo',
      imageScaleMode: mode,
      imageRotation
    }
    const node = { width: 200, height: 200 }
    const original = imageFillMatrix(fill, node, 80, 40)
    const crop = cropImageTransform(fill, node, 80, 40)
    const converted = imageFillMatrix(
      { ...fill, imageScaleMode: 'CROP', imageTransform: crop },
      node,
      80,
      40
    )

    for (let index = 0; index < original.length; index++)
      expect(converted[index]).toBeCloseTo(original[index], 8)
  })

  test('starts a tiled image from the Fill framing, as Figma does', () => {
    const tile: Fill = {
      type: 'IMAGE',
      color: { r: 0, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true,
      imageHash: 'photo',
      imageScaleMode: 'TILE',
      scale: 0.5
    }
    const crop = cropImageTransform(tile, { width: 200, height: 200 }, 400, 200)
    expect(crop.m00).toBeCloseTo(0.5, 8)
    expect(crop.m02).toBeCloseTo(0.25, 8)
    expect(crop.m11).toBeCloseTo(1, 8)
    expect(crop.m12).toBeCloseTo(0, 8)
  })
})

describe('imageTransformMetrics', () => {
  test('reports zoom relative to the Cover frame', () => {
    expect(
      imageTransformMetrics(coverImageTransform(400, 200, 100, 100), 400, 200, 100, 100)
    ).toEqual({ zoom: 100, rotation: 0 })
    // Contained in the layer, a square image is half as large.
    const contained = { m00: 2, m01: 0, m02: -0.5, m10: 0, m11: 1, m12: 0 }
    expect(imageTransformMetrics(contained, 400, 200, 100, 100)).toEqual({ zoom: 50, rotation: 0 })
  })

  test('keeps Cover zoom and reports a 30-degree rotated cover', () => {
    const cover = coverImageTransform(400, 200, 100, 100)
    const radians = Math.PI / 6
    const inverse = Matrix.invert(Matrix.fromAffine(cover))
    if (!inverse) throw new Error('Missing cover inverse')
    const source = Matrix.multiply(Matrix.scaled(400, 200), inverse)
    const center = Matrix.mapPoint(source, { x: 0.5, y: 0.5 })
    const turned = Matrix.multiply(Matrix.rotated(radians, center.x, center.y), source)
    const crop = Matrix.invert(Matrix.multiply(Matrix.scaled(1 / 400, 1 / 200), turned))
    if (!crop) throw new Error('Missing rotated crop matrix')
    const rotated = Matrix.toAffine(crop)

    expect(imageTransformMetrics(rotated, 400, 200, 100, 100)?.zoom).toBeCloseTo(100, 8)
    expect(imageTransformMetrics(rotated, 400, 200, 100, 100)?.rotation).toBeCloseTo(30, 8)
  })

  test('measures a picture on its side against the cover of its turned sides', () => {
    // An 80 × 40 picture turned a quarter fills a 40 × 80 layer exactly.
    const turned = { m00: 0, m01: 1, m02: 0, m10: -1, m11: 0, m12: 1 }
    expect(imageTransformMetrics(turned, 40, 80, 80, 40)?.zoom).toBeCloseTo(100, 8)
  })

  test('returns null for non-finite or singular transforms', () => {
    expect(
      imageTransformMetrics({ m00: 0, m01: 0, m02: 0, m10: 0, m11: 0, m12: 0 }, 400, 200, 100, 100)
    ).toBeNull()
    expect(
      imageTransformMetrics(
        { m00: Infinity, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
        400,
        200,
        100,
        100
      )
    ).toBeNull()
  })
})

// 37 × 21 images, encoded by Pillow, and AVIF by avifenc.
const IMAGES = [
  [
    'PNG',
    'image/png',
    'iVBORw0KGgoAAAANSUhEUgAAACUAAAAVCAIAAABOhrD5AAAANklEQVR4nO3NMREAAAzCQIp/z60EllwnXkAyq1f+3ak/luFe0h/LcC/pj2W4l/THMtxL+hPqAPB4ASnUWyUUAAAAAElFTkSuQmCC'
  ],
  [
    'GIF',
    'image/gif',
    'R0lGODdhJQAVAIEAAP8AAAAAAAAAAAAAACwAAAAAJQAVAEAILwABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatzIsaPHjyBDihxJsqRJkgEBADs='
  ],
  ['lossless WebP', 'image/webp', 'UklGRhwAAABXRUJQVlA4TA8AAAAvJAAFAAcQ/Y/+ByKi/wEA'],
  [
    'lossy WebP',
    'image/webp',
    'UklGRk4AAABXRUJQVlA4IEIAAACQAwCdASolABUAPm02l0ikIyIhJWgAgA2JZwDPkoB+AAAr98NwAP7wm0P/5BcsLrka//yA/5Af8gP/498Ql180AAA='
  ],
  [
    'AVIF',
    'image/avif',
    'AAAAHGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZgAAAOltZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAAQ0AAAAaAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGhpcHJwAAAASWlwY28AAAAUaXNwZQAAAAAAAAAlAAAAFQAAAA5waXhpAAAAAAEIAAAADGF2MUOBABwAAAAAE2NvbHJuY2x4AAEAAgAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAIm1kYXQSAAoGGBUkowqAMg4f8P/xQOlFjYHjUiqlgA=='
  ]
] as const

/** A JPEG whose frame header, declaring 37 × 21, follows a segment before it. */
const JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc4, 0x00, 0x02, 0xff, 0xc0, 0x00, 0x11,
  0x08, 0x00, 0x15, 0x00, 0x25, 0x03
])

/** A VP8X WebP header, declaring a 37 × 21 canvas as width and height less one. */
const EXTENDED_WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x16, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58,
  0x0a, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x24, 0x00, 0x00, 0x14, 0x00, 0x00
])

/** An AVIF header whose clean aperture (`clap`) box makes `image-size` read a width of −8192. */
const NEGATIVE_WIDTH_AVIF = new Uint8Array([
  0x00, 0x00, 0x00, 0x10, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x40, 0x6d, 0x65, 0x74, 0x61, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x34,
  0x69, 0x70, 0x72, 0x70, 0x00, 0x00, 0x00, 0x2c, 0x69, 0x70, 0x63, 0x6f, 0x00, 0x00, 0x00, 0x14,
  0x69, 0x73, 0x70, 0x65, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x10, 0x00,
  0x00, 0x00, 0x00, 0x10, 0x63, 0x6c, 0x61, 0x70, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x20, 0x01
])

describe('imageHeader', () => {
  test.each(IMAGES)('reads a %s header', (_format, type, base64) => {
    expect(imageHeader(toUint8Array(base64))).toEqual({ type, width: 37, height: 21 })
  })

  test('reads a JPEG frame header past the segments before it', () => {
    expect(imageHeader(JPEG)).toEqual({ type: 'image/jpeg', width: 37, height: 21 })
  })

  test('reads an extended WebP canvas size', () => {
    expect(imageHeader(EXTENDED_WEBP)).toEqual({ type: 'image/webp', width: 37, height: 21 })
  })

  test('gives null for headers cut short before the size', () => {
    const cut = [
      toUint8Array(IMAGES[0][2]).slice(0, 20),
      toUint8Array(IMAGES[1][2]).slice(0, 8),
      JPEG.slice(0, 20),
      EXTENDED_WEBP.slice(0, 26)
    ]
    for (const bytes of cut) {
      expect(imageHeader(bytes)).toBeNull()
    }
  })

  test('gives null for a size that is not positive', () => {
    expect(imageHeader(NEGATIVE_WIDTH_AVIF)).toBeNull()
  })

  test('gives null for bytes it cannot read and for formats documents do not store', () => {
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>'
    )
    const signatureOnly = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    for (const bytes of [
      new TextEncoder().encode('not an image'),
      new Uint8Array(),
      svg,
      signatureOnly
    ]) {
      expect(imageHeader(bytes)).toBeNull()
    }
  })
})

describe('imageMimeType', () => {
  test('reads the type from the header', () => {
    expect(IMAGES.map(([, , base64]) => imageMimeType(toUint8Array(base64)))).toEqual(
      IMAGES.map(([, type]) => type)
    )
    expect(imageMimeType(JPEG)).toBe('image/jpeg')
  })

  test('reports bytes it cannot read as PNG', () => {
    expect(imageMimeType(new TextEncoder().encode('RIFF\0\0\0\0WAVEfmt '))).toBe('image/png')
    expect(imageMimeType(new Uint8Array())).toBe('image/png')
  })
})

describe('imageSize', () => {
  test('gives the size from the header, or null for bytes it cannot read', () => {
    expect(imageSize(toUint8Array(IMAGES[0][2]))).toEqual({ width: 37, height: 21 })
    expect(imageSize(new TextEncoder().encode('not an image'))).toBeNull()
  })

  test.each([
    [1, { width: 37, height: 21 }],
    [3, { width: 37, height: 21 }],
    [6, { width: 21, height: 37 }],
    [8, { width: 21, height: 37 }]
  ])('gives a JPEG with Exif orientation %i the size it shows at', (orientation, size) => {
    // An APP1 segment with a little-endian TIFF header and one entry, the orientation.
    const exif = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0]
    const entry = [1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0]
    const jpeg = new Uint8Array([0xff, 0xd8, ...exif, ...entry, ...JPEG.slice(2)])
    expect(imageHeader(jpeg)).toMatchObject({ width: 37, height: 21, orientation })
    expect(imageSize(jpeg)).toEqual(size)
  })
})

describe('isSVGFile', () => {
  test('takes the SVG media type, or an .svg name when the system gives no type', () => {
    expect(isSVGFile({ name: 'icon', type: 'image/svg+xml' })).toBe(true)
    expect(isSVGFile({ name: 'Icon.SVG', type: '' })).toBe(true)
    expect(isSVGFile({ name: 'icon.svg', type: 'image/png' })).toBe(false)
  })
})

describe('parseDataURL', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const text = (url: string) => {
    const parsed = parseDataURL(url)
    return parsed && { mimeType: parsed.mimeType, text: new TextDecoder().decode(parsed.bytes) }
  }

  test('decodes a Base64 body with its media type', () => {
    const parsed = parseDataURL(imageDataURL(PNG))
    expect(parsed?.mimeType).toBe('image/png')
    expect(parsed?.bytes).toEqual(PNG)
  })

  test('reads the scheme, type, and encoding without regard to case or line breaks', () => {
    const base64 = fromUint8Array(PNG)
    const parsed = parseDataURL(
      `DATA:Image/PNG;charset=x;BASE64,${base64.slice(0, 5)}\n${base64.slice(5)}`
    )
    expect(parsed?.mimeType).toBe('image/png')
    expect(parsed?.bytes).toEqual(PNG)
  })

  test('unescapes a percent-encoded body', () => {
    expect(text('data:image/svg+xml,%3Csvg%2F%3E')).toEqual({
      mimeType: 'image/svg+xml',
      text: '<svg/>'
    })
    expect(text('data:,caf%C3%A9')).toEqual({ mimeType: 'text/plain', text: 'café' })
  })

  test('keeps a percent sign that starts no escape', () => {
    expect(text('data:text/plain,100% done')).toEqual({ mimeType: 'text/plain', text: '100% done' })
    expect(text('data:image/svg+xml,<svg width="100%"/>')?.text).toBe('<svg width="100%"/>')
  })

  test('refuses escapes that are bytes rather than UTF-8 text', () => {
    const escaped = Array.from(PNG, (byte) => `%${byte.toString(16).padStart(2, '0')}`).join('')
    expect(parseDataURL(`data:image/png,${escaped}`)).toBeNull()
  })

  test('refuses Base64 cut short or not Base64 at all', () => {
    expect(parseDataURL('data:image/png;base64,iVBORw0KG')).toBeNull()
    expect(parseDataURL('data:image/png;base64,not*base64')).toBeNull()
  })

  test('refuses anything that is not a data URL', () => {
    expect(parseDataURL(fromUint8Array(PNG))).toBeNull()
    expect(parseDataURL('https://example.com/a.png')).toBeNull()
    expect(parseDataURL('data:image/png;base64')).toBeNull()
  })
})

describe('imageDataURL and svgDataURL', () => {
  test('write data URLs parseDataURL reads back', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1#"/></svg>'
    const parsedSVG = parseDataURL(svgDataURL(svg))
    expect(parsedSVG?.mimeType).toBe('image/svg+xml')
    expect(new TextDecoder().decode(parsedSVG?.bytes)).toBe(svg)

    const parsedJPEG = parseDataURL(imageDataURL(JPEG))
    expect(parsedJPEG?.mimeType).toBe('image/jpeg')
    expect(parsedJPEG?.bytes).toEqual(JPEG)
  })
})

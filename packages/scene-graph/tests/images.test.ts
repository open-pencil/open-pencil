import { describe, expect, test } from 'bun:test'

import { fromUint8Array, toUint8Array } from 'js-base64'

import type { Fill } from '@open-pencil/scene-graph'
import {
  computeImageHash,
  coverImageTransform,
  imageDataURL,
  imageHeader,
  imageMimeType,
  imageSize,
  imageTransformOnLayer,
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

describe('imageHeader', () => {
  test.each(IMAGES)('reads a %s header', (_format, type, base64) => {
    expect(imageHeader(toUint8Array(base64))).toEqual({ type, width: 37, height: 21 })
  })

  test('reads a JPEG frame header past the segments before it', () => {
    expect(imageHeader(JPEG)).toEqual({ type: 'image/jpeg', width: 37, height: 21 })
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

describe('imageTransformOnLayer', () => {
  const fill = (scaleMode: Fill['imageScaleMode'], extra: Partial<Fill> = {}): Fill => ({
    type: 'IMAGE',
    color: { r: 0, g: 0, b: 0, a: 0 },
    opacity: 1,
    visible: true,
    imageScaleMode: scaleMode,
    ...extra
  })
  const node = { width: 40, height: 40 }

  test('gives a crop back as it is on the same layer', () => {
    const imageTransform = { m00: 0.5, m01: 0, m02: 0.2, m10: 0, m11: 0.5, m12: 0.3 }
    const crop = imageTransformOnLayer(
      fill('CROP', { imageTransform }),
      node,
      node,
      Matrix.identity(),
      20,
      10
    )
    for (const [key, value] of Object.entries(imageTransform)) {
      expect(crop?.[key as keyof typeof imageTransform]).toBeCloseTo(value, 12)
    }
  })

  test('crops a Fill image to where it drew on a layer that sits in the right half', () => {
    const crop = imageTransformOnLayer(
      fill('FILL'),
      node,
      { width: 80, height: 40 },
      Matrix.translated(-40, 0),
      20,
      10
    )
    expect(crop).toEqual({ m00: 1, m01: 0, m02: -0.25, m10: 0, m11: 1, m12: 0 })
  })

  test('gives nothing for a layer with no area', () => {
    expect(
      imageTransformOnLayer(fill('FILL'), node, { width: 0, height: 40 }, Matrix.identity(), 20, 10)
    ).toBeNull()
  })
})

import { describe, expect, test } from 'bun:test'
import { createCipheriv } from 'node:crypto'

import { parseFigBuffer, streamFigArchive, writeFigArchive } from '#fig/archive/index'
import { maxZipArchiveSize } from '#fig/zip/limits'
import { readStreamBytes, zipStream } from '#fig/zip/stream'

import { asDouble } from '@open-pencil/test-support/doubles'

const FOUR_GIB = 2 ** 32
const EMPTY = new Uint8Array()
const NO_MEDIA = { canvasFig: EMPTY, thumbnailPNG: EMPTY, metaJSON: '{}' }

function bytesOf(byteLength: number): Uint8Array {
  return asDouble<Uint8Array>({ byteLength })
}

/** Noise from a cipher under a fixed key, the same bytes on every run. */
function incompressible(size: number): Uint8Array {
  const cipher = createCipheriv('aes-128-ctr', new Uint8Array(16), new Uint8Array(16))
  return new Uint8Array(cipher.update(new Uint8Array(size)))
}

function image(byteLength: number) {
  return { name: 'images/large', data: bytesOf(byteLength) }
}

describe('an archive ZIP cannot hold without ZIP64', () => {
  test('is sized as it is written', async () => {
    const entries = [
      { name: 'canvas.fig', data: new Uint8Array(1500) },
      { name: 'images/é', data: new Uint8Array(3) },
      { name: 'empty', data: EMPTY }
    ]
    const written = await readStreamBytes(zipStream(entries))
    expect(maxZipArchiveSize(entries)).toBe(written.byteLength)
  })

  test.each([1, 7000, 100_000, 3_000_000])(
    'is sized no smaller than it is written when %d deflated bytes do not compress',
    async (size) => {
      const data = incompressible(size)
      const entries = [{ name: 'meta.json', data, deflate: true }]
      const written = (await readStreamBytes(zipStream(entries))).byteLength
      expect(written).toBeGreaterThan(size)
      expect(maxZipArchiveSize(entries)).toBeGreaterThanOrEqual(written)
    }
  )

  test('is refused before anything of it is written', () => {
    const overhead = maxZipArchiveSize([image(0)])
    expect(() => zipStream([image(FOUR_GIB - 2 - overhead)])).not.toThrow()
    expect(() => zipStream([image(FOUR_GIB - 1 - overhead)])).toThrow('takes more than 4 GB')
  })

  test('is refused when its images together pass the limit', () => {
    const images = [image(FOUR_GIB / 2), image(FOUR_GIB / 2)]
    expect(() => streamFigArchive({ ...NO_MEDIA, images })).toThrow('takes more than 4 GB')
  })

  test('is refused when written whole', () => {
    const input = {
      schemaDeflated: EMPTY,
      kiwiData: EMPTY,
      thumbnailPNG: EMPTY,
      metaJSON: '{}',
      images: [image(FOUR_GIB)]
    }
    expect(() => writeFigArchive(input)).toThrow('takes more than 4 GB')
  })

  test('is refused for more entries than its directory counts', () => {
    const entries = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ name: String(index), data: EMPTY }))
    expect(() => zipStream(entries(65_534))).not.toThrow()
    expect(() => zipStream(entries(65_535))).toThrow('too many images and videos')
  })

  test('is not opened, and says its size is why', () => {
    const file = asDouble<ArrayBuffer>({ byteLength: FOUR_GIB })
    expect(() => parseFigBuffer(file)).toThrow('larger than 4 GB and cannot be opened')
  })
})

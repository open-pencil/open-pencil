import { describe, expect, test } from 'bun:test'

import { strToU8, zipSync } from 'fflate'

import {
  MAX_UNPACKED_BYTES,
  parseSketchFile,
  readSketchArchive,
  SketchFileError
} from '@open-pencil/sketch'
import {
  group,
  rawSketchArchive,
  rectangle,
  sketchArchive
} from '@open-pencil/test-support/sketch/archive'

import { readLayers } from './helpers/read'

const TOO_LARGE = 'This .sketch file unpacks to more than 1 GB and cannot be opened.'

/**
 * `archive` with the sizes its central directory declares for every entry replaced: each header
 * (signature 0x02014b50) records the packed size at +20 and the unpacked size at +24.
 */
function withDeclaredSizes(
  archive: Uint8Array,
  sizes: { packed: number | undefined; unpacked: number }
): Uint8Array {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength)
  for (let offset = 0; offset + 4 <= archive.byteLength; offset++) {
    if (view.getUint32(offset, true) !== 0x02014b50) continue
    if (sizes.packed !== undefined) view.setUint32(offset + 20, sizes.packed, true)
    view.setUint32(offset + 24, sizes.unpacked, true)
  }
  return archive
}

describe('readSketchArchive', () => {
  test('refuses a file that is not a ZIP archive, as Sketch 42 and earlier wrote', () => {
    expect(() => readSketchArchive(strToU8('SQLite format 3'))).toThrow(SketchFileError)
  })

  test('asks for a file saved before format 121 to be saved again in a current Sketch', () => {
    expect(() => readSketchArchive(sketchArchive([], { version: 97, appVersion: '48.2' }))).toThrow(
      'This .sketch file was saved by Sketch 48.2 (file format 97). Open it in a current Sketch and save it again.'
    )
  })

  test('names the file a broken archive misses', () => {
    expect(() => readSketchArchive(zipSync({ 'meta.json': strToU8('{"version":146}') }))).toThrow(
      'This .sketch file has no document.json'
    )
  })

  test('refuses an entry that declares more than the archive may unpack, before inflating it', () => {
    const archive = withDeclaredSizes(
      sketchArchive([], { files: { 'images/a.png': new Uint8Array(64) } }),
      { packed: undefined, unpacked: MAX_UNPACKED_BYTES + 1 }
    )
    expect(() => readSketchArchive(archive)).toThrow(TOO_LARGE)
  })

  test('adds up what the entries declare', () => {
    // Stored entries copy only their few packed bytes, so the entries let through stay small.
    const payload = new Uint8Array(64)
    const stored = zipSync({ a: payload, b: payload, c: payload }, { level: 0 })
    const archive = withDeclaredSizes(stored, {
      packed: undefined,
      unpacked: MAX_UNPACKED_BYTES / 2
    })
    expect(() => readSketchArchive(archive)).toThrow(TOO_LARGE)
  })

  test('counts a stored entry by the bytes it copies, whatever unpacked size it declares', () => {
    const stored = zipSync({ 'images/a.png': new Uint8Array(64) }, { level: 0 })
    const archive = withDeclaredSizes(stored, { packed: MAX_UNPACKED_BYTES * 2, unpacked: 0 })
    expect(() => readSketchArchive(archive)).toThrow(TOO_LARGE)
  })

  test('refuses a layer without the fields every layer has', () => {
    const archive = rawSketchArchive([{ _class: 'rectangle', name: 'No ID' }])
    expect(() => readSketchArchive(archive)).toThrow(SketchFileError)
  })

  test('keeps the archive’s images and fonts, and whether its colours are Display P3', () => {
    const image = new Uint8Array([1, 2, 3])
    const archive = readSketchArchive(
      sketchArchive([], { colorSpace: 2, files: { 'images/a.png': image } })
    )
    expect(archive.displayP3).toBe(true)
    expect(archive.files.get('images/a.png')).toEqual(image)
  })
})

describe('parseSketchFile', () => {
  test('reads each page with its layers bottom first', () => {
    const { page, children } = readLayers([
      rectangle({ name: 'Bottom' }),
      group([rectangle({ name: 'Inner' })], { name: 'Top' })
    ])
    expect(page.name).toBe('Page 1')
    expect(children.map((node) => node.name)).toEqual(['Bottom', 'Top'])
  })

  test('reads a Display P3 document’s colours as Display P3', () => {
    const { graph } = parseSketchFile(sketchArchive([], { colorSpace: 2 }))
    expect(graph.documentColorSpace).toBe('display-p3')
  })

  test('counts the layers it does not read yet by kind', () => {
    const { skipped } = parseSketchFile(
      rawSketchArchive([{ ...rectangle(), _class: 'futureLayer' }])
    )
    expect(Object.fromEntries(skipped)).toEqual({ futureLayer: 1 })
  })
})

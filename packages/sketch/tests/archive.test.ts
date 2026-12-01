import { describe, expect, test } from 'bun:test'

import { strToU8, zipSync } from 'fflate'

import {
  MAX_UNPACKED_BYTES,
  parseSketchFile,
  readSketchArchive,
  SketchFileError
} from '@open-pencil/sketch'

import { group, readLayers, rectangle, sketchArchive } from './helpers/archive'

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

  test('refuses an archive that declares more than it may unpack, before inflating it', () => {
    const archive = sketchArchive([], { files: { 'images/a.png': new Uint8Array(64) } })
    const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength)
    // Each central directory header (signature 0x02014b50) records its entry's unpacked size at +24.
    for (let offset = 0; offset + 4 <= archive.byteLength; offset++) {
      if (view.getUint32(offset, true) === 0x02014b50) {
        view.setUint32(offset + 24, MAX_UNPACKED_BYTES / 2, true)
      }
    }
    expect(() => readSketchArchive(archive)).toThrow(
      'This .sketch file unpacks to more than 1 GB and cannot be opened.'
    )
  })

  test('refuses a layer without the fields every layer has', () => {
    const archive = sketchArchive([{ _class: 'rectangle', name: 'No ID' }])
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
    const { skipped } = parseSketchFile(sketchArchive([{ ...rectangle(), _class: 'futureLayer' }]))
    expect(Object.fromEntries(skipped)).toEqual({ futureLayer: 1 })
  })
})

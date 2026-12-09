import { describe, expect, test } from 'bun:test'

import { unzipSync } from 'fflate'

import { createDocumentGraph } from '@open-pencil/core'
import { BUILTIN_IO_FORMATS, documentKindOfFile, IORegistry } from '@open-pencil/core/io'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { readAseFile, writeAseFile } from '@open-pencil/sprite'
import { expectDefined } from '@open-pencil/test-support/assert'
import {
  aseFile,
  aseFrame,
  aseImageCel,
  aseLayer,
  rgbaPixels
} from '@open-pencil/test-support/sprite/ase'

const io = new IORegistry(BUILTIN_IO_FORMATS)

/** Two frames of one layer, so a copy that kept only the frame shown would lose one. */
const ANIMATION = aseFile({
  layers: [aseLayer('Ball')],
  frames: [
    aseFrame([aseImageCel(0, 1, 1, rgbaPixels(1, { r: 255, g: 0, b: 0, a: 255 }))]),
    aseFrame([aseImageCel(0, 1, 1, rgbaPixels(1, { r: 0, g: 0, b: 255, a: 255 }), { x: 2 })])
  ]
})

async function written(graph: Parameters<typeof io.writeDocument>[1]) {
  const result = await io.writeDocument('aseprite', graph)
  return readAseFile(expectDefined(result.data instanceof Uint8Array ? result.data : null, 'bytes'))
}

describe('Aseprite sprites as documents', () => {
  test('opens .aseprite and .ase files as pixel art named after the file', async () => {
    for (const name of ['hero.aseprite', 'hero.ASE']) {
      const { graph, sourceFormat } = await io.readDocument({ name, data: writeAseFile(ANIMATION) })
      expect({ kind: graph.documentKind, sourceFormat }).toEqual({
        kind: 'pixel',
        sourceFormat: 'aseprite'
      })
      const page = expectDefined(graph.getPages()[0], 'page')
      expect(graph.getChildren(page.id)[0]?.name).toBe('hero')
      expect(documentKindOfFile(name)).toBe('pixel')
      expect(io.findReader(name)?.id).toBe('aseprite')
    }
    expect(io.findReader('hero.fig')?.id).toBe('fig')
  })

  test('saves the sprite back as the file it was', async () => {
    const { graph } = await io.readDocument({
      name: 'hero.aseprite',
      data: writeAseFile(ANIMATION)
    })
    expect(await written(graph)).toEqual(ANIMATION)
  })

  test('keeps a pixel document as a design-headed .fig marked as pixel art, every frame included', async () => {
    const { graph } = await io.readDocument({
      name: 'hero.aseprite',
      data: writeAseFile(ANIMATION)
    })
    const bytes = await exportFigFile(graph)
    const canvas = expectDefined(unzipSync(bytes)['canvas.fig'], 'canvas')
    expect(new TextDecoder().decode(canvas.slice(0, 8))).toBe('fig-kiwi')
    const reopened = await parseFigFile(bytes.slice().buffer)
    expect(reopened.documentKind).toBe('pixel')
    expect(await written(reopened)).toEqual(ANIMATION)
  })

  test('saves a new pixel document as an empty 32 by 32 sprite', async () => {
    const file = await written(createDocumentGraph('pixel', 'light'))
    expect({ width: file.width, height: file.height, layers: file.layers.length }).toEqual({
      width: 32,
      height: 32,
      layers: 1
    })
  })
})

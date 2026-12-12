import { expect, setDefaultTimeout, spyOn, test } from 'bun:test'

import { layerNamed } from '#core-tests/helpers/fig/patch'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'

import { BUILTIN_IO_FORMATS, IORegistry } from '#core/io'
import * as figFormatModule from '#core/io/formats/fig'
import { parseFigFile, parseFigFileViaWorker } from '#core/io/formats/fig/read'
import { releaseFigPopulationWorker, stopFigReaderWorker } from '#core/kiwi/fig/population/client'
import { figArchive } from '#core/kiwi/fig/session/archive/access'

setDefaultTimeout(30_000)

const PHOTOS = [
  new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]),
  new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 4, 5, 6, 7])
]

async function photoArchive(): Promise<Uint8Array> {
  await initCodec()
  const source = new SceneGraph()
  const pageId = source.getPages()[0].id
  PHOTOS.forEach((photo, index) => {
    const imageHash = computeImageHash(photo)
    source.images.set(imageHash, photo)
    source.createNode('RECTANGLE', pageId, {
      name: `Photo ${index}`,
      x: index * 50,
      width: 40,
      height: 40,
      fills: [
        {
          type: 'IMAGE',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          imageHash,
          imageScaleMode: 'FILL'
        }
      ]
    })
  })
  return exportFigFile(source)
}

function expectPhotos(graph: SceneGraph): void {
  for (const photo of PHOTOS) {
    expect(graph.images.get(computeImageHash(photo))).toEqual(photo)
  }
}

function imageBuffers(graph: SceneGraph): Set<ArrayBufferLike> {
  return new Set([...graph.images.values()].map((image) => image.buffer))
}

/**
 * Flips a byte of each image and reads it back from the archive the document keeps, which sees
 * the flip only when the image is a view of that very archive rather than of a copy of it.
 */
async function expectImagesInKeptArchive(graph: SceneGraph): Promise<void> {
  const archive = figArchive(graph)
  expect(archive).toBeDefined()
  for (const image of graph.images.values()) {
    const last = image.byteLength - 1
    image[last] ^= 0xff
    try {
      const kept = await archive?.original()
      expect(kept?.[image.byteOffset + last]).toBe(image[last])
    } finally {
      image[last] ^= 0xff
    }
  }
}

test('an opened .fig shares its images with one copy of the archive and saves them unchanged', async () => {
  const bytes = await photoArchive()
  const input = bytes.slice()

  const opened = await parseFigFile(input.buffer, { populate: 'first-page' })

  expectPhotos(opened)
  const [archive, ...others] = imageBuffers(opened)
  expect(others).toEqual([])
  expect(archive).not.toBe(input.buffer)
  expect(archive?.byteLength).toBe(bytes.byteLength)
  await expectImagesInKeptArchive(opened)
  expect(await exportFigFile(opened)).toEqual(bytes)

  opened.updateNode(layerNamed(opened, 'Photo 0').id, { name: 'Edited' })
  const saved = parseFigBuffer((await exportFigFile(opened)).slice().buffer)
  expect(new Map(saved.images)).toEqual(
    new Map(PHOTOS.map((photo) => [computeImageHash(photo), photo]))
  )
})

test('overwriting the bytes a .fig was opened from leaves its images and its save intact', async () => {
  const bytes = await photoArchive()
  const input = bytes.slice()
  const viaBuffer = await parseFigFile(input.buffer, { populate: 'first-page' })
  const padded = new Uint8Array(bytes.byteLength + 3)
  padded.set(bytes, 3)
  const viaView = await parseFigFile(padded.subarray(3), { populate: 'first-page' })
  const read = bytes.slice()
  const viaIO = (
    await new IORegistry(BUILTIN_IO_FORMATS).readDocument({ name: 'photos.fig', data: read })
  ).graph

  input.fill(0)
  padded.fill(0)
  read.fill(0)

  for (const graph of [viaBuffer, viaView, viaIO]) {
    expectPhotos(graph)
    expect(await exportFigFile(graph)).toEqual(bytes)
  }
})

test('a .fig document is read from the bytes it was handed, not a copy of them', async () => {
  const read = await photoArchive()
  const parse = spyOn(figFormatModule, 'parseFigFile')
  try {
    await new IORegistry(BUILTIN_IO_FORMATS).readDocument({ name: 'photos.fig', data: read })
    expect(parse).toHaveBeenCalledTimes(1)
    expect(parse.mock.calls[0]?.[0]).toBe(read)
  } finally {
    parse.mockRestore()
  }
})

test('a worker-opened .fig receives its images as views of the archive it is sent', async () => {
  const bytes = await photoArchive()

  const opened = await parseFigFileViaWorker(bytes.slice().buffer, { populate: 'first-page' })
  try {
    expectPhotos(opened)
    const [archive, ...others] = imageBuffers(opened)
    expect(others).toEqual([])
    expect(archive?.byteLength).toBe(bytes.byteLength)
    expect(await exportFigFile(opened)).toEqual(bytes)
    stopFigReaderWorker(opened)
    await expectImagesInKeptArchive(opened)
  } finally {
    releaseFigPopulationWorker(opened)
  }
})

test('a worker that reads every page sends its images with the archive it read them from', async () => {
  const bytes = await photoArchive()

  const opened = await parseFigFileViaWorker(bytes.slice().buffer, { populate: 'all' })

  expectPhotos(opened)
  expect([...imageBuffers(opened)].map((archive) => new Uint8Array(archive))).toEqual([bytes])
})

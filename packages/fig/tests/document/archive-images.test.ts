import { expect, spyOn, test } from 'bun:test'

import * as archiveModule from '#fig/archive/index'
import { parseFigBuffer, writeFigArchive } from '#fig/archive/index'
import { materializeFigArchive } from '#fig/document/materialize'
import { createFigDocumentSession } from '#fig/document/session'
import { isEqual } from 'es-toolkit'
import { deflateSync, unzipSync } from 'fflate'

import {
  createNodeChangesMessage,
  encodeMessage,
  getSchemaBytes,
  initCodec
} from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'

const IMAGE_BYTES = 256 * 1024
const IMAGE_COUNT = 4

function generatedImage(seed: number): Uint8Array {
  const bytes = new Uint8Array(IMAGE_BYTES)
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = (index * 31 + seed) & 0xff
  }
  return bytes
}

const images = Array.from({ length: IMAGE_COUNT }, (_, seed) => ({
  name: `images/${seed.toString(16).padStart(40, '0')}`,
  data: generatedImage(seed)
}))

async function archiveWithImages(): Promise<ArrayBuffer> {
  await initCodec()
  const archive = writeFigArchive({
    schemaDeflated: deflateSync(getSchemaBytes()),
    kiwiData: encodeMessage(
      createNodeChangesMessage(0, 0, [
        {
          guid: { sessionID: 0, localID: 0 },
          type: 'DOCUMENT',
          phase: 'CREATED',
          name: 'Document'
        }
      ])
    ),
    thumbnailPNG: new Uint8Array(),
    metaJSON: '{}',
    images
  })
  return new Uint8Array(archive).buffer
}

function imageCopies(slicedFrom: readonly unknown[]): number {
  return slicedFrom.filter(
    (source) => source instanceof Uint8Array && source.byteLength === IMAGE_BYTES
  ).length
}

function openCountingImageCopies(open: (bytes: ArrayBuffer) => SceneGraph, bytes: ArrayBuffer) {
  const parseFigBuffer = archiveModule.parseFigBuffer
  const unzipped = new Map<string, Uint8Array>()
  const parse = spyOn(archiveModule, 'parseFigBuffer').mockImplementation((...args) => {
    const parsed = parseFigBuffer(...args)
    for (const [hash, data] of parsed.images) {
      unzipped.set(hash, data)
    }
    return parsed
  })
  const slice = spyOn(Uint8Array.prototype, 'slice')
  try {
    const graph = open(bytes)
    return { graph, unzipped, copies: imageCopies(slice.mock.contexts) }
  } finally {
    slice.mockRestore()
    parse.mockRestore()
  }
}

test.each([
  ['a session', (bytes: ArrayBuffer) => createFigDocumentSession(bytes).graph],
  ['a whole-archive read', (bytes: ArrayBuffer) => materializeFigArchive(bytes).graph]
])('%s keeps the images it unzipped without copying them again', async (_, open) => {
  const bytes = await archiveWithImages()
  const { graph, unzipped, copies } = openCountingImageCopies(open, bytes)

  expect(copies).toBe(0)
  for (const { name, data } of images) {
    const hash = name.slice('images/'.length)
    const image = graph.images.get(hash)
    expect(image).toEqual(data)
    expect(image?.buffer).toBe(unzipped.get(hash)?.buffer)
    expect(image?.buffer).toBe(bytes)
  }
})

test.each([
  [
    'a session',
    (bytes: ArrayBuffer, given: ReadonlyMap<string, Uint8Array>) =>
      createFigDocumentSession(bytes, { images: given }).graph
  ],
  [
    'a whole-archive read',
    (bytes: ArrayBuffer, given: ReadonlyMap<string, Uint8Array>) =>
      materializeFigArchive(bytes, { images: given }).graph
  ]
])('%s copies the images a caller hands in', async (_, open) => {
  const bytes = await archiveWithImages()
  const given = new Map([['caller', generatedImage(IMAGE_COUNT)]])

  const graph = open(bytes, given)
  const kept = graph.images.get('caller')

  expect(kept).toEqual(given.get('caller'))
  expect(kept?.buffer).not.toBe(given.get('caller')?.buffer)
  for (const { name } of images) {
    expect(graph.images.has(name.slice('images/'.length))).toBe(false)
  }
})

const CENTRAL_SIGNATURE = 0x02014b50
const CENTRAL_COMPRESSED_SIZE = 20
const CENTRAL_LOCAL_OFFSET = 42

function centralHeaderOf(archive: Uint8Array, name: string): number {
  const data = new DataView(archive.buffer, archive.byteOffset, archive.byteLength)
  const encoded = new TextEncoder().encode(name)
  for (let offset = 0; offset + encoded.byteLength <= archive.byteLength; offset++) {
    const named = archive.subarray(offset + 46, offset + 46 + encoded.byteLength)
    if (data.getUint32(offset, true) === CENTRAL_SIGNATURE && isEqual(named, encoded)) {
      return offset
    }
  }
  throw new Error(`No central header names ${name}`)
}

test.each([
  ['a local header the directory misplaces', CENTRAL_LOCAL_OFFSET, (value: number) => value + 1],
  ['a size that runs past the end of the file', CENTRAL_COMPRESSED_SIZE, () => 1 << 30]
])('an archive with %s on one image still opens, as fflate reads it', async (_, field, broken) => {
  const archive = new Uint8Array(await archiveWithImages())
  const header = centralHeaderOf(archive, images[0].name)
  const data = new DataView(archive.buffer)
  data.setUint32(header + field, broken(data.getUint32(header + field, true)), true)
  const unzipped = unzipSync(archive)

  const parsed = parseFigBuffer(archive.slice().buffer)

  expect(new Map(parsed.images)).toEqual(
    new Map(images.map(({ name }) => [name.slice('images/'.length), unzipped[name]]))
  )
  expect(parsed.images[1][1]).toEqual(images[1].data)
})

const END_RECORD_BYTES = 22
const END_ENTRIES_ON_DISK = 8
const END_ENTRY_COUNT = 10
const END_DIRECTORY_SIZE = 12
const END_DIRECTORY_OFFSET = 16

function withEndRecord(archive: Uint8Array, edit: (end: DataView) => void): Uint8Array {
  const edited = archive.slice()
  const endStart = edited.byteLength - END_RECORD_BYTES
  edit(new DataView(edited.buffer, endStart, END_RECORD_BYTES))
  return edited
}

function withEntryCount(archive: Uint8Array, count: (listed: number) => number): Uint8Array {
  return withEndRecord(archive, (end) => {
    const counted = count(end.getUint16(END_ENTRY_COUNT, true))
    end.setUint16(END_ENTRIES_ON_DISK, counted, true)
    end.setUint16(END_ENTRY_COUNT, counted, true)
  })
}

test.each([
  [
    'a directory size that covers only the canvas record',
    (archive: Uint8Array) =>
      withEndRecord(archive, (end) => {
        const directoryStart = end.getUint32(END_DIRECTORY_OFFSET, true)
        const canvasRecord = centralHeaderOf(archive, 'thumbnail.png') - directoryStart
        end.setUint32(END_DIRECTORY_SIZE, canvasRecord, true)
      })
  ],
  [
    'a directory size of zero',
    (archive: Uint8Array) =>
      withEndRecord(archive, (end) => end.setUint32(END_DIRECTORY_SIZE, 0, true))
  ],
  [
    'an entry count above the records present',
    (archive: Uint8Array) => withEntryCount(archive, (listed) => listed + 1)
  ],
  [
    'an entry count below the records present',
    (archive: Uint8Array) => withEntryCount(archive, (listed) => listed - 1)
  ],
  [
    'an entries-on-disk count below the total it gives',
    (archive: Uint8Array) =>
      withEndRecord(archive, (end) =>
        end.setUint16(END_ENTRIES_ON_DISK, end.getUint16(END_ENTRY_COUNT, true) - 1, true)
      )
  ]
])('an archive whose end record gives %s opens as fflate reads it', async (_, broken) => {
  const archive = broken(new Uint8Array(await archiveWithImages()))
  const unzipped = unzipSync(archive)
  const fflateImages = Object.entries(unzipped)
    .filter(([name]) => name.startsWith('images/'))
    .map(([name, data]): [string, Uint8Array] => [name.slice('images/'.length), data])

  const parsed = parseFigBuffer(archive.slice().buffer)

  expect(fflateImages.length).toBeGreaterThan(0)
  expect(new Map(parsed.images)).toEqual(new Map(fflateImages))
})

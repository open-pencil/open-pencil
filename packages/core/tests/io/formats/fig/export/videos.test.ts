import { expect, setDefaultTimeout, spyOn, test } from 'bun:test'

import { open } from '#core-tests/helpers/fig/archive'
import { unzipSync, zipSync, type Zippable } from 'fflate'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { readZipDirectory } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type Fill, type SceneNode } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'
import { layerNamed } from '@open-pencil/test-support/traversal'

import { parseFigFileViaWorker } from '#core/io/formats/fig/read'
import { releaseFigPopulationWorker } from '#core/kiwi/fig/population/client'

setDefaultTimeout(60_000)

const POSTER = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])
const PHOTO = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 2])
const CLIP = Uint8Array.from({ length: 4096 }, (_, index) => index % 7)
const UNUSED_CLIP = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])
const [posterName, photoName, clipName, unusedName] = [POSTER, PHOTO, CLIP, UNUSED_CLIP].map(
  (bytes) => computeImageHash(bytes)
)

const media = { color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true } as const
const videoFill: Fill = {
  ...media,
  type: 'VIDEO',
  imageHash: posterName,
  videoHash: clipName,
  imageScaleMode: 'FILL'
}
const photoFill: Fill = {
  ...media,
  type: 'IMAGE',
  imageHash: photoName,
  imageScaleMode: 'FILL'
}

const videoEntry = `videos/${clipName}`
const unusedEntry = `videos/${unusedName}`
const clips = { [videoEntry]: CLIP, [unusedEntry]: UNUSED_CLIP }

/** Two layers and an instance showing one clip, as Figma saves them, with `videos` in the archive. */
async function archiveWith(videos: Zippable): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  graph.images.set(posterName, POSTER)
  graph.images.set(photoName, PHOTO)
  const size = { width: 160, height: 90 }
  graph.createNode('RECTANGLE', page, { ...size, name: 'First', fills: [photoFill, videoFill] })
  graph.createNode('RECTANGLE', page, { ...size, name: 'Second', x: 200, fills: [videoFill] })
  const component = graph.createNode('COMPONENT', page, { ...size, name: 'Player', x: 400 })
  graph.createNode('RECTANGLE', component.id, { ...size, name: 'Screen', fills: [videoFill] })
  const instance = expectDefined(graph.createInstance(component.id, page, { x: 600 }))
  graph.updateNode(instance.id, { name: 'Placed player' })
  return zipSync({ ...unzipSync(await exportFigFile(graph)), ...videos }, { level: 0 })
}

/** Keyframes are records only a whole write places, so the next save does not patch the archive. */
function animate(graph: SceneGraph, name: string): void {
  const keyframes = [0, 1].map((time) => ({
    time,
    value: { type: 'FLOAT' as const, value: time },
    easing: easingPreset('LINEAR')
  }))
  graph.updateNode(layerNamed(graph, name).id, {
    keyframeTracks: { opacity: { operation: 'SET', keyframes } }
  })
}

function lock(graph: SceneGraph, name: string): void {
  graph.updateNode(layerNamed(graph, name).id, { locked: true })
}

const savesOf = [
  ['written whole', animate],
  ['patched into its archive', lock]
] as const

function videosIn(bytes: Uint8Array): Record<string, Uint8Array> {
  return Object.fromEntries(
    Object.entries(unzipSync(bytes)).filter(([name]) => name.startsWith('videos/'))
  )
}

function mediaOf(layer: SceneNode) {
  return layer.fills.map((fill) => [fill.type, fill.imageHash, fill.videoHash])
}

test.each(savesOf)('a file %s keeps its videos, save after save', async (_, edit) => {
  let saved = await archiveWith(clips)
  for (const name of ['First', 'Second']) {
    const graph = await open(saved)
    edit(graph, name)
    saved = await exportFigFile(graph)
    expect(videosIn(saved)).toEqual(clips)
  }

  const reopened = await open(saved)
  const video = ['VIDEO', posterName, clipName]
  expect(mediaOf(layerNamed(reopened, 'First'))).toEqual([['IMAGE', photoName, undefined], video])
  expect(mediaOf(layerNamed(reopened, 'Second'))).toEqual([video])
  const [placed] = reopened.getChildren(layerNamed(reopened, 'Placed player').id)
  expect(mediaOf(placed)).toEqual([video])
})

test('a document written whole twice without reopening keeps its videos', async () => {
  const graph = await open(await archiveWith(clips))
  animate(graph, 'First')
  await exportFigFile(graph)
  animate(graph, 'Second')
  expect(videosIn(await exportFigFile(graph))).toEqual(clips)
})

test.each(['all', 'first-page'] as const)(
  'a file a worker opened with %s pages is written whole with its videos',
  async (populate) => {
    const bytes = await archiveWith(clips)
    const graph = await parseFigFileViaWorker(bytes.slice().buffer, { populate })
    try {
      expect(graph.videos.get(clipName)?.buffer).toBe(graph.images.get(photoName)?.buffer)
      animate(graph, 'First')
      expect(videosIn(await exportFigFile(graph))).toEqual(clips)
    } finally {
      releaseFigPopulationWorker(graph)
    }
  }
)

test('videos stay views of the archive and are written without compressing them', async () => {
  const graph = await open(await archiveWith(clips))
  const archive = graph.images.get(photoName)?.buffer
  expect(expectDefined(archive).byteLength).toBeGreaterThan(CLIP.byteLength)
  expect(graph.videos.get(clipName)?.buffer).toBe(archive)

  animate(graph, 'First')
  const written = readZipDirectory(await exportFigFile(graph))
  const entry = expectDefined(written?.find(({ name }) => name === videoEntry))
  expect([entry.method, entry.compressedSize]).toEqual([0, CLIP.byteLength])
})

const LOCAL_HEADER_BYTES = 30

async function archiveWithUnreadableClip(): Promise<Uint8Array> {
  const bytes = await archiveWith({
    [videoEntry]: [CLIP, { level: 9 }],
    [unusedEntry]: UNUSED_CLIP
  })
  const entry = expectDefined(readZipDirectory(bytes)?.find(({ name }) => name === videoEntry))
  const contents = entry.localOffset + LOCAL_HEADER_BYTES + entry.name.length
  return bytes.fill(0xff, contents, contents + entry.compressedSize)
}

test.each(savesOf)('a file %s survives a clip it cannot read', async (_, edit) => {
  const graph = await open(await archiveWithUnreadableClip())
  edit(graph, 'First')
  const saved = await exportFigFile(graph)
  expect(videosIn(saved)).toEqual({ [unusedEntry]: UNUSED_CLIP })
  expect(mediaOf(layerNamed(await open(saved), 'Second'))).toEqual([
    ['VIDEO', posterName, clipName]
  ])
})

test('opening a file with a clip it cannot read warns once, naming the clip', async () => {
  const bytes = await archiveWithUnreadableClip()
  const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    await open(bytes)
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      `[.fig] Video "${clipName}" could not be read, a save leaves it out:`
    ])
  } finally {
    warn.mockRestore()
  }
})

const END_RECORD_BYTES = 22
const END_RECORD_ENTRY_COUNT = 10

/** The archive with a directory that miscounts its entries, so its reader unpacks a copy of each. */
function withMiscountedDirectory(bytes: Uint8Array): Uint8Array {
  const end = new DataView(bytes.buffer, bytes.byteOffset + bytes.byteLength - END_RECORD_BYTES)
  const count = end.getUint16(END_RECORD_ENTRY_COUNT, true)
  // The count for this disk stays right: fflate reads entries by it, and the directory is flagged.
  end.setUint16(END_RECORD_ENTRY_COUNT, count + 1, true)
  return bytes
}

test('a file with a damaged directory opens without a clip it cannot read', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    const graph = await open(withMiscountedDirectory(await archiveWithUnreadableClip()))
    expect([...graph.videos]).toEqual([[unusedName, UNUSED_CLIP]])
    expect(warn).toHaveBeenCalledTimes(1)
  } finally {
    warn.mockRestore()
  }
})

const CENTRAL_ENTRY_SIZE = 24
const CENTRAL_ENTRY_NAME = 46

/** The archive with its deflated clip declared as `size` bytes unpacked. */
async function archiveDeclaringClipOf(size: number): Promise<Uint8Array> {
  const bytes = await archiveWith({ [videoEntry]: [CLIP, { level: 9 }] })
  const listed = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).lastIndexOf(
    videoEntry
  )
  const header = listed - CENTRAL_ENTRY_NAME
  new DataView(bytes.buffer, bytes.byteOffset + header).setUint32(CENTRAL_ENTRY_SIZE, size, true)
  return bytes
}

test('a file whose entries unpack to more than 1 GB is refused before unpacking them', async () => {
  const oversized = 1024 ** 3 + 1
  await expect(open(await archiveDeclaringClipOf(oversized))).rejects.toThrow('more than 1 GB')
  const damaged = withMiscountedDirectory(await archiveDeclaringClipOf(oversized))
  await expect(open(damaged)).rejects.toThrow('more than 1 GB')
})

test.each(savesOf)('a file %s survives a clip it does not hold', async (_, edit) => {
  const graph = await open(await archiveWith({}))
  edit(graph, 'First')
  const saved = await exportFigFile(graph)
  expect(videosIn(saved)).toEqual({})
  expect(mediaOf(layerNamed(await open(saved), 'Second'))).toEqual([
    ['VIDEO', posterName, clipName]
  ])
})

import { expect, setDefaultTimeout, test } from 'bun:test'

import { open } from '#core-tests/helpers/fig/archive'
import { layerNamed, pageNamed } from '#core-tests/helpers/fig/patch'

import { createEditor } from '@open-pencil/core'
import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import { readLottie, withLottie } from '@open-pencil/scene-graph/lottie'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

setDefaultTimeout(60_000)

const png = (id: number) => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, id])
const [DELETED, SHOWN, UNLOADED, SOURCE] = [1, 2, 3, 4].map(png)
const [deleted, shown, unloaded, source] = [DELETED, SHOWN, UNLOADED, SOURCE].map(computeImageHash)

function imageFill(imageHash: string): Fill {
  return {
    type: 'IMAGE',
    color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: 1,
    visible: true,
    imageHash,
    imageScaleMode: 'FILL'
  }
}

/** Two photos, a second page with one of its own, and a frame that keeps the file it came from. */
async function photos(): Promise<SceneGraph> {
  await initCodec()
  const graph = new SceneGraph()
  for (const bytes of [DELETED, SHOWN, UNLOADED, SOURCE])
    graph.images.set(computeImageHash(bytes), bytes)
  const [first] = graph.getPages()
  const size = { width: 40, height: 40 }
  graph.createNode('RECTANGLE', first.id, { ...size, name: 'Old', fills: [imageFill(deleted)] })
  graph.createNode('RECTANGLE', first.id, { ...size, name: 'Photo', fills: [imageFill(shown)] })
  const frame = graph.createNode('FRAME', first.id, { ...size, name: 'Animation' })
  graph.updateNode(frame.id, {
    pluginData: withLottie(frame, { source, format: 'json', frameRate: 30, fingerprint: 'spin' })
  })
  const second = graph.addPage('Second')
  graph.createNode('RECTANGLE', second.id, { ...size, name: 'Far', fills: [imageFill(unloaded)] })
  return graph
}

function imagesIn(saved: Uint8Array): string[] {
  return parseFigBuffer(saved.slice().buffer)
    .images.map(([name]) => name)
    .sort()
}

/** Keyframes are records only a whole write places, so the save does not patch the archive. */
function animate(graph: SceneGraph): void {
  const keyframes = [0, 1].map((time) => ({
    time,
    value: { type: 'FLOAT' as const, value: time },
    easing: easingPreset('LINEAR')
  }))
  graph.updateNode(layerNamed(graph, 'Photo').id, {
    keyframeTracks: { opacity: { operation: 'SET', keyframes } }
  })
}

const kept = [shown, unloaded, source].sort()

test('a new document is written without the image of a deleted layer', async () => {
  const graph = await photos()
  expect(imagesIn(await exportFigFile(graph))).toEqual([deleted, ...kept].sort())
  graph.deleteNode(layerNamed(graph, 'Old').id)
  expect(imagesIn(await exportFigFile(graph))).toEqual(kept)
})

test.each([
  ['patched into its archive', () => undefined],
  ['written whole', animate]
] as const)(
  'a file %s drops the image of a deleted layer and keeps those of pages not loaded',
  async (_, edit) => {
    const graph = await open(await exportFigFile(await photos()))
    expect(graph.getChildren(pageNamed(graph, 'Second').id)).toEqual([])
    graph.deleteNode(layerNamed(graph, 'Old').id)
    edit(graph)
    expect(imagesIn(await exportFigFile(graph))).toEqual(kept)
  }
)

test('an image another layer still shows stays in the file', async () => {
  const graph = await open(await exportFigFile(await photos()))
  graph.updateNode(layerNamed(graph, 'Photo').id, { fills: [imageFill(deleted)] })
  graph.deleteNode(layerNamed(graph, 'Old').id)
  expect(imagesIn(await exportFigFile(graph))).toEqual([deleted, unloaded, source].sort())
})

test('an image plugin data names in escaped JSON stays in the file', async () => {
  const graph = await photos()
  // Another tool may escape any character of a JSON string, and the reader still finds the image.
  const frame = layerNamed(graph, 'Animation')
  const escaped = `\\u00${source.charCodeAt(0).toString(16)}${source.slice(1)}`
  graph.updateNode(frame.id, {
    pluginData: frame.pluginData.map((entry) => ({
      ...entry,
      value: entry.value.replace(source, escaped)
    }))
  })
  expect(readLottie(layerNamed(graph, 'Animation'))?.source).toBe(source)
  expect(imagesIn(await exportFigFile(graph))).toContain(source)
})

test('undoing a delete after a save writes the image again', async () => {
  const graph = await open(await exportFigFile(await photos()))
  const editor = createEditor({ graph })
  try {
    editor.select([layerNamed(graph, 'Old').id])
    editor.deleteSelected()
    expect(imagesIn(await exportFigFile(editor.graph))).toEqual(kept)

    editor.undoAction()
    const reopened = await open(await exportFigFile(editor.graph))
    const [fill] = layerNamed(reopened, 'Old').fills
    expect(reopened.images.get(expectDefined(fill.imageHash))).toEqual(DELETED)
  } finally {
    editor.dispose()
  }
})

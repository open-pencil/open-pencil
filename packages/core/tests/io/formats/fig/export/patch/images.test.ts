import { expect, setDefaultTimeout, test } from 'bun:test'

import { encodeArchive, open } from '#core-tests/helpers/fig/archive'
import { fixtureBytes, recordsOf } from '#core-tests/helpers/fig/patch'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import {
  createMeshPaint,
  meshOfPaint,
  uniformMesh,
  withMeshPaints
} from '@open-pencil/scene-graph/mesh'
import { stillContentKey } from '@open-pencil/scene-graph/paints'
import { expectDefined } from '@open-pencil/test-support/assert'
import { layerNamed } from '@open-pencil/test-support/traversal'

setDefaultTimeout(60_000)

test('an archive whose images Figma cannot read is written whole, every image by its SHA-1', async () => {
  const graph = await open(await legacyImageArchive())
  graph.updateNode(layerNamed(graph, 'Photo 0').id, { name: 'Edited' })

  for (const saved of [
    await exportFigFile(graph),
    await exportFigFile(await open(await legacyImageArchive()))
  ]) {
    const photos = [...recordsOf(saved).values()].filter((record) => record.fillPaints?.length)
    const parsed = parseFigBuffer(saved.slice().buffer as ArrayBuffer)
    expect(photos.map((record) => paintImageName(record))).toEqual([PHOTO_NAME, PHOTO_NAME])
    expect(parsed.images.map(([name]) => name)).toEqual([PHOTO_NAME])
  }
})

const PHOTO = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 7, 7, 7])
const PHOTO_NAME = computeImageHash(PHOTO)
/** A name an image had before images were named by their SHA-1. */
const LEGACY_NAME = '0123456789abcdef0123456789abcdef01234567'

function paintImageName(record: NodeChange): string | undefined {
  const hash = record.fillPaints?.[0]?.image?.hash
  return hash instanceof Uint8Array ? Buffer.from(hash).toString('hex') : undefined
}

/** Two layers painted with one image that the archive holds under a legacy name. */
async function legacyImageArchive(): Promise<Uint8Array> {
  await initCodec()
  const source = new SceneGraph()
  source.images.set(PHOTO_NAME, PHOTO)
  for (const index of [0, 1]) {
    source.createNode('RECTANGLE', source.getPages()[0].id, {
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
          imageHash: PHOTO_NAME,
          imageScaleMode: 'FILL'
        }
      ]
    })
  }
  const parsed = parseFigBuffer((await exportFigFile(source)).slice().buffer as ArrayBuffer)
  for (const record of parsed.nodeChanges) {
    const image = record.fillPaints?.[0]?.image
    if (image) image.hash = Uint8Array.from(Buffer.from(LEGACY_NAME, 'hex'))
  }
  return encodeArchive(parsed, [{ name: `images/${LEGACY_NAME}`, data: PHOTO }])
}

const MESH = uniformMesh(3, 2, (column) => ({ r: column / 2, g: 0.2, b: 1 - column / 2, a: 1 }))
const FRAME = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])

/** Gives `layer` a mesh fill, whose still frame the document holds under a name of its own. */
function fillWithMesh(graph: SceneGraph, layer: SceneNode): void {
  const { paint, mesh } = createMeshPaint(MESH)
  graph.images.set(mesh.image, FRAME)
  graph.updateNode(layer.id, { fills: [paint] })
  const frame = { width: layer.width, height: layer.height, key: stillContentKey(MESH) }
  graph.updateNode(layer.id, {
    pluginData: withMeshPaints(
      expectDefined(graph.getNode(layer.id)),
      [paint],
      [{ ...mesh, frame }]
    )
  })
}

test('a mesh fill added to a layer the archive holds reopens with its frame', async () => {
  const graph = await open(await fixtureBytes())
  // The layer's record is in the archive, so the save writes only its changed fields.
  fillWithMesh(graph, layerNamed(graph, 'A'))

  const reopened = await open(await exportFigFile(graph))
  const layer = layerNamed(reopened, 'A')
  const [fill] = layer.fills
  expect(fill.imageHash).toBe(computeImageHash(FRAME))
  expect(reopened.images.get(fill.imageHash ?? '')).toEqual(FRAME)
  expect(meshOfPaint(layer, fill)).not.toBeNull()
})

const REDRAWN = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 2])

test('a mesh frame redrawn on a layer whose mesh the archive holds reopens redrawn', async () => {
  const first = await open(await fixtureBytes())
  const added = layerNamed(first, 'B')
  const { paint, mesh } = createMeshPaint(MESH)
  first.images.set(mesh.image, FRAME)
  // A new layer is a whole record, so this save names the frame by its SHA-1 already.
  const fresh = first.createNode('RECTANGLE', added.parentId ?? first.rootId, {
    name: 'M',
    width: 10,
    height: 10,
    fills: [paint]
  })
  first.updateNode(fresh.id, {
    pluginData: withMeshPaints(
      expectDefined(first.getNode(fresh.id)),
      [paint],
      [{ ...mesh, frame: { width: 10, height: 10, key: stillContentKey(MESH) } }]
    )
  })
  const graph = await open(await exportFigFile(first))
  const layer = layerNamed(graph, 'M')
  const saved = expectDefined(layer.fills[0].imageHash)
  expect(saved).toBe(computeImageHash(FRAME))
  // An earlier save of this document checks its archive images once.
  await exportFigFile(graph)
  // As a redraw does: new bytes under the name the frame has, and the mesh records the redraw.
  graph.images.set(saved, REDRAWN)
  const entry = expectDefined(meshOfPaint(layer, layer.fills[0]))
  graph.updateNode(layer.id, {
    pluginData: withMeshPaints(layer, layer.fills, [
      { ...entry, frame: { width: 10, height: 10, key: 'redrawn' } }
    ])
  })

  const reopened = await open(await exportFigFile(graph))
  const again = layerNamed(reopened, 'M')
  const [fill] = again.fills
  expect(reopened.images.get(fill.imageHash ?? '')).toEqual(REDRAWN)
  expect(meshOfPaint(again, fill)).not.toBeNull()
})

test('a mesh frame redrawn while the file is written is stored under the SHA-1 of its bytes', async () => {
  const graph = await open(await fixtureBytes())
  fillWithMesh(graph, layerNamed(graph, 'A'))
  const name = expectDefined(layerNamed(graph, 'A').fills[0].imageHash)
  // The preview is drawn after the records are named; a redraw then puts new bytes under the frame's name.
  const redrawsThenFails = new Proxy(
    {},
    {
      get() {
        graph.images.set(name, REDRAWN)
        throw new Error('no canvas')
      }
    }
  )

  const saved = await exportFigFile(graph, { ck: {} as never, renderer: redrawsThenFails as never })
  const reopened = await open(saved)
  // The fill names the frame the records were written from, and the file holds those bytes.
  const [fill] = layerNamed(reopened, 'A').fills
  expect(reopened.images.get(fill.imageHash ?? '')).toEqual(FRAME)
  for (const [hash, bytes] of reopened.images) expect(hash).toBe(computeImageHash(bytes))
})

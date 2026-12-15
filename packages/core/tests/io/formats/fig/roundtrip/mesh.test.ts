import { expect, setDefaultTimeout, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import {
  createMeshPaint,
  meshOfPaint,
  uniformMesh,
  withMeshPaints
} from '@open-pencil/scene-graph/mesh'
import { stillContentKey } from '@open-pencil/scene-graph/paints'
import { expectDefined } from '@open-pencil/test-support/assert'
import { collectAllNodes } from '@open-pencil/test-support/fig/traversal'

setDefaultTimeout(60_000)

const MESH = uniformMesh(3, 2, (column) => ({ r: column / 2, g: 0.2, b: 1 - column / 2, a: 1 }))

/**
 * A mesh paint is an image paint of its still frame with the mesh in plugin data, so a `.fig`
 * archive keeps both: Figma draws the frame, and OpenPencil reads the mesh back under the frame's
 * SHA-1, which Figma names images by.
 */
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])

/** A document with one layer, `Mesh`, filled with a mesh whose frame is `PNG`. */
function meshDocument() {
  const graph = new SceneGraph()
  const { paint, mesh } = createMeshPaint(MESH)
  const frame = { width: 120, height: 80, key: stillContentKey(MESH) }
  graph.images.set(mesh.image, PNG)
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    name: 'Mesh',
    width: 120,
    height: 80,
    fills: [paint]
  })
  graph.updateNode(node.id, { pluginData: withMeshPaints(node, [paint], [{ ...mesh, frame }]) })
  return { graph, mesh, frame }
}

async function readMeshLayer(bytes: Uint8Array) {
  const read = await parseFigFile(bytes.buffer as ArrayBuffer)
  const layer = expectDefined(
    collectAllNodes(read).find((candidate) => candidate.name === 'Mesh'),
    'mesh layer'
  )
  return { read, layer }
}

/**
 * A mesh paint is an image paint of its still frame with the mesh in plugin data, so a `.fig`
 * archive keeps both: Figma draws the frame, and OpenPencil reads the mesh back under the frame's
 * SHA-1, which Figma names images by.
 */
test('a mesh fill keeps its frame and mesh through a .fig archive', async () => {
  await initCodec()
  const { graph, mesh, frame } = meshDocument()

  const { read, layer } = await readMeshLayer(await exportFigFile(graph))
  const [fill] = layer.fills
  const figmaName = computeImageHash(PNG)
  expect(fill).toMatchObject({ type: 'IMAGE', imageHash: figmaName })
  expect(read.images.get(figmaName)).toEqual(PNG)
  expect(meshOfPaint(layer, fill)).toEqual({ ...mesh, image: figmaName, frame })
})

test('a mesh frame redrawn while the file is written keeps the frame its records name', async () => {
  await initCodec()
  const { graph, mesh } = meshDocument()
  // The preview is drawn after the records are named; a redraw then puts new bytes under the frame's name.
  const redrawsThenFails = new Proxy(
    {},
    {
      get() {
        graph.images.set(mesh.image, new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 2]))
        throw new Error('no canvas')
      }
    }
  )

  const bytes = await exportFigFile(graph, { ck: {} as never, renderer: redrawsThenFails as never })
  const { read, layer } = await readMeshLayer(bytes)
  expect(read.images.get(layer.fills[0].imageHash ?? '')).toEqual(PNG)
  for (const [hash, image] of read.images) expect(hash).toBe(computeImageHash(image))
})

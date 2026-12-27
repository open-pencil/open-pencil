import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  createMeshPaint,
  isMeshFrameCurrent,
  meshOfPaint,
  readMeshPaints,
  uniformMesh,
  withMeshPaints
} from '@open-pencil/scene-graph/mesh'
import { stillContentKey } from '@open-pencil/scene-graph/paints'

const MESH = uniformMesh(2, 2, (column) => ({ r: column, g: 0, b: 1 - column, a: 1 }))

function rectangle() {
  const graph = new SceneGraph()
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, { width: 100, height: 50 })
  return { graph, node }
}

describe('mesh paints', () => {
  test('an image paint draws the mesh whose frame it shows', () => {
    const { graph, node } = rectangle()
    const { paint, mesh } = createMeshPaint(MESH)
    graph.updateNode(node.id, { fills: [paint], pluginData: withMeshPaints(node, [paint], [mesh]) })
    const stored = graph.getNode(node.id)
    if (!stored) throw new Error('missing node')

    expect(meshOfPaint(stored, paint)?.mesh).toEqual(MESH)
    expect(meshOfPaint(stored, { ...paint, imageHash: 'replaced' })).toBeNull()
  })

  test('removing the paint drops its mesh', () => {
    const { node } = rectangle()
    const { paint, mesh } = createMeshPaint(MESH)
    const withMesh = { ...node, pluginData: withMeshPaints(node, [paint], [mesh]) }
    expect(readMeshPaints({ pluginData: withMeshPaints(withMesh, []) })).toEqual([])
  })

  test('a frame is current only for the mesh and size it was drawn for', () => {
    const { mesh } = createMeshPaint(MESH)
    const drawn = { ...mesh, frame: { width: 100, height: 50, key: stillContentKey(MESH) } }
    expect(isMeshFrameCurrent(drawn, { width: 100, height: 50 })).toBe(true)
    expect(isMeshFrameCurrent(drawn, { width: 120, height: 50 })).toBe(false)
    const recoloured = { ...drawn, mesh: uniformMesh(2, 2, () => ({ r: 1, g: 1, b: 1, a: 1 })) }
    expect(isMeshFrameCurrent(recoloured, { width: 100, height: 50 })).toBe(false)
  })
})

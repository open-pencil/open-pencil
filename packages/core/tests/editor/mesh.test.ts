import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { renderJSX } from '@open-pencil/core/design-jsx'
import { hitTestMeshHandles, meshHandleLayout } from '@open-pencil/core/geometry'
import { SceneGraph } from '@open-pencil/scene-graph'
import { copyFills } from '@open-pencil/scene-graph/copy'
import { imageHeader } from '@open-pencil/scene-graph/images'
import { meshOfPaint, uniformMesh } from '@open-pencil/scene-graph/mesh'
import { stillContentKey } from '@open-pencil/scene-graph/paints'

const RED = { r: 1, g: 0, b: 0, a: 1 }
const BLUE = { r: 0, g: 0, b: 1, a: 1 }
const MESH = uniformMesh(2, 2, (column) => (column ? BLUE : RED))

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

function setup() {
  const graph = new SceneGraph()
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    width: 40,
    height: 20,
    fills: [{ type: 'SOLID', color: RED, opacity: 0.5, visible: true }]
  })
  const editor = createEditor({ graph })
  editors.push(editor)
  const read = () => {
    const current = editor.graph.getNode(node.id)
    if (!current) throw new Error('missing node')
    return current
  }
  return { editor, id: node.id, read }
}

describe('mesh gradient paints', () => {
  test('a fill becomes a mesh as one undo step, keeping its opacity', () => {
    const { editor, id, read } = setup()
    const before = read().fills

    editor.setMeshPaint([id], 'fills', 0, MESH)
    const [paint] = read().fills
    expect(paint).toMatchObject({ type: 'IMAGE', opacity: 0.5 })
    expect(meshOfPaint(read(), paint)?.mesh).toEqual(MESH)

    editor.undoAction()
    expect(read().fills).toEqual(before)
    expect(meshOfPaint(read(), paint)).toBeNull()
  })

  test('changing the mesh keeps the paint’s image', () => {
    const { editor, id, read } = setup()
    editor.setMeshPaint([id], 'fills', 0, MESH)
    const image = read().fills[0].imageHash
    const recoloured = uniformMesh(2, 2, () => BLUE)

    editor.setMeshPaint([id], 'fills', 0, recoloured)
    expect(read().fills[0].imageHash).toBe(image)
    expect(meshOfPaint(read(), read().fills[0])?.mesh).toEqual(recoloured)
  })

  test('its still frame is drawn at twice the layer’s size once the edit settles', async () => {
    const { editor, id, read } = setup()
    editor.setMeshPaint([id], 'fills', 0, MESH)
    await editor.settleMeshFrames()

    const paint = read().fills[0]
    const mesh = meshOfPaint(read(), paint)
    expect(mesh?.frame).toEqual({ width: 40, height: 20, key: stillContentKey(MESH) })
    const bytes = editor.graph.images.get(paint.imageHash ?? '')
    expect(bytes && imageHeader(bytes)).toEqual({ type: 'image/jpeg', width: 80, height: 40 })
  })
})

describe('mesh frames', () => {
  test('undoing an edit draws the frame of the mesh it puts back', async () => {
    const { editor, id, read } = setup()
    editor.setMeshPaint([id], 'fills', 0, MESH)
    await editor.settleMeshFrames()
    const image = read().fills[0].imageHash ?? ''
    const first = editor.graph.images.get(image)

    editor.setMeshPaint(
      [id],
      'fills',
      0,
      uniformMesh(2, 2, () => BLUE)
    )
    await editor.settleMeshFrames()
    expect(editor.graph.images.get(image)).not.toEqual(first)

    editor.undoAction()
    await editor.settleMeshFrames()
    expect(editor.graph.images.get(image)).toEqual(first)
  })

  test('editing one of two layers that share a frame leaves the other its frame', async () => {
    const { editor, id, read } = setup()
    editor.setMeshPaint([id], 'fills', 0, MESH)
    await editor.settleMeshFrames()
    const shared = read().fills[0].imageHash ?? ''
    const frame = editor.graph.images.get(shared)
    // A duplicate copies the paint and its plugin data as they are.
    const copy = editor.graph.createNode('RECTANGLE', editor.graph.getPages()[0].id, {
      width: 40,
      height: 20,
      fills: copyFills(read().fills),
      pluginData: structuredClone(read().pluginData)
    })

    editor.setMeshPaint(
      [id],
      'fills',
      0,
      uniformMesh(2, 2, () => BLUE)
    )
    await editor.settleMeshFrames()

    expect(read().fills[0].imageHash).not.toBe(shared)
    expect(editor.graph.getNode(copy.id)?.fills[0].imageHash).toBe(shared)
    expect(editor.graph.images.get(shared)).toEqual(frame)
  })

  test('a paint becoming a mesh keeps its blend mode', () => {
    const { editor, id, read } = setup()
    editor.graph.updateNode(id, { fills: [{ ...read().fills[0], blendMode: 'MULTIPLY' }] })
    editor.setMeshPaint([id], 'fills', 0, MESH)
    expect(read().fills[0].blendMode).toBe('MULTIPLY')
  })

  test('design JSX rendered without an editor keeps a still of each mesh', async () => {
    const graph = new SceneGraph()
    const [result] = await renderJSX(
      graph,
      "<Frame w={20} h={10} bg={mesh({ columns: 2, rows: 2, colors: ['#f00', '#00f', '#f00', '#00f'] })} />"
    )
    const node = graph.getNode(result.id)
    const image = node?.fills[0].imageHash ?? ''
    expect(graph.images.has(image)).toBe(true)
  })
})

describe('mesh editing', () => {
  test('selecting another layer puts its mesh’s points away', () => {
    const { editor, id } = setup()
    editor.setMeshPaint([id], 'fills', 0, MESH)
    editor.select([id])
    editor.state.meshEdit = { nodeId: id, paint: 'fills', index: 0, point: 0, mirror: true }
    editor.select([])
    expect(editor.state.meshEdit).toBeNull()
  })
})

describe('mesh handles', () => {
  const layout = meshHandleLayout(
    uniformMesh(3, 3, () => RED),
    100,
    100,
    4,
    (local) => ({
      x: local.x + 10,
      y: local.y + 10
    })
  )

  test('only the selected point shows its handles', () => {
    expect(layout.points).toHaveLength(9)
    expect(layout.edges).toHaveLength(12)
    expect(layout.handles.map((handle) => handle.side)).toEqual(['left', 'right', 'top', 'bottom'])
    expect(layout.handles[1].end).toEqual({ x: 72.5, y: 60 })
  })

  test('a press takes a handle before the point under it', () => {
    expect(hitTestMeshHandles(layout, { x: 73, y: 61 })).toEqual({
      kind: 'handle',
      index: 4,
      side: 'right'
    })
    expect(hitTestMeshHandles(layout, { x: 108, y: 12 })).toEqual({ kind: 'point', index: 2 })
    expect(hitTestMeshHandles(layout, { x: 40, y: 40 })).toBeNull()
  })
})

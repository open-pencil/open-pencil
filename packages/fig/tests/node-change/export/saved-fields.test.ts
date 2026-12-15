import { describe, expect, test } from 'bun:test'

import { sceneNodeToKiwi, FigBlobTable } from '#fig/node-change/index'

import type { Paint } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

const SOLID: Paint = {
  type: 'SOLID',
  color: { r: 1, g: 0, b: 0, a: 1 },
  opacity: 0.25,
  visible: true,
  blendMode: 'NORMAL'
}

/** A rectangle read from a file whose record held `saved`, then changed by `edit`. */
function record(saved: Record<string, unknown>, edit?: (node: SceneNode) => string[]) {
  const graph = new SceneGraph()
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, { name: 'Layer' })
  node.source = {
    ...node.source,
    format: 'fig',
    id: '5:5',
    fig: { ...node.source.fig, rawNodeFields: saved }
  }
  if (edit) node.source.editedFields = edit(node)
  const [change] = sceneNodeToKiwi(
    node,
    { sessionID: 0, localID: 1 },
    0,
    { value: 100 },
    graph,
    new FigBlobTable()
  )
  return change
}

describe('a field the file saved', () => {
  test('fills in where the layer writes nothing', () => {
    expect(record({ scatterStrokeSettings: { count: 3 } }).scatterStrokeSettings).toEqual({
      count: 3
    })
  })

  test('is never written over a field the layer owns', () => {
    const written = record({ maxSize: { value: { x: 10, y: 10 } }, pageType: 'FIGJAM' })
    expect(written.maxSize).toBeUndefined()
    expect(written.pageType).toBeUndefined()
  })

  test('replaces what the layer writes until an edit makes it stale', () => {
    const paint = (node: SceneNode) => {
      node.fills = [{ type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 1, visible: true }]
    }
    const untouched = record({ fillPaints: [SOLID] }, (node) => {
      paint(node)
      return []
    })
    expect(untouched.fillPaints).toEqual([SOLID])

    const edited = record({ fillPaints: [SOLID] }, (node) => {
      paint(node)
      return ['fills']
    })
    expect(edited.fillPaints?.[0]?.color).toMatchObject({ r: 0, g: 0, b: 1 })
  })

  test('keeps a default the file wrote, at the value the layer has now', () => {
    expect(record({}).miterLimit).toBeUndefined()
    expect(record({ miterLimit: 12 }).miterLimit).toBe(4)
  })

  test('is written as saved when no rule names it and the layer wrote it too', () => {
    // The layer always writes its join, so the saved one never replaces it.
    expect(record({ strokeJoin: 'ROUND' }).strokeJoin).toBe('MITER')
  })

  test('keeps one outline while an edit replaces the other', () => {
    const savedOutline = [{ windingRule: 'NONZERO', commandsBlob: 7 }]
    const written = record({ fillGeometry: savedOutline, strokeGeometry: savedOutline }, (node) => {
      node.strokeGeometry = [{ windingRule: 'EVENODD', commandsBlob: new Uint8Array([1, 2]) }]
      return ['strokeGeometry']
    })

    expect(written.fillGeometry).toEqual(savedOutline)
    expect(written.strokeGeometry).toHaveLength(1)
    expect(written.strokeGeometry?.[0].windingRule).toBe('ODD')
  })

  test.each([
    ['beside a saved fill outline', [{ windingRule: 'NONZERO', commandsBlob: 7 }]],
    ['alone', undefined]
  ])('drops a stroke outline baked for a join the layer no longer has, %s', (_, fillGeometry) => {
    const baked = [{ windingRule: 'NONZERO', commandsBlob: 7 }]
    const others = fillGeometry ? { fillGeometry } : {}
    const written = record({ ...others, strokeGeometry: baked }, (node) => {
      node.strokeGeometry = [{ windingRule: 'NONZERO', commandsBlob: new Uint8Array([1, 2]) }]
      node.strokeJoin = 'ROUND'
      return ['strokeJoin']
    })

    expect(written.strokeGeometry).toBeUndefined()
    expect(written.fillGeometry).toEqual(fillGeometry)
  })
})

import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { computeAllLayouts } from '#core/layout'

// Figma desktop (2026-12-01): a layer keeps 1 px on an axis it fills when its parent has no room
// there, as in a 20 px frame with 16 px padding on each side.
function squeezed(
  layoutMode: 'HORIZONTAL' | 'VERTICAL' | 'GRID',
  children: Partial<SceneNode>[],
  type: 'RECTANGLE' | 'LINE' = 'RECTANGLE'
) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const frame = graph.createNode('FRAME', page.id, {
    width: 20,
    height: 200,
    layoutMode,
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    paddingLeft: 16,
    paddingRight: 16,
    ...(layoutMode === 'GRID' ? { gridTemplateColumns: [{ sizing: 'FR', value: 1 }] } : {})
  })
  const nodes = children.map((fields) =>
    graph.createNode(type, frame.id, { width: 100, height: 100, ...fields })
  )
  computeAllLayouts(graph, page.id)
  const widen = () => {
    graph.updateNode(frame.id, { width: 300 })
    computeAllLayouts(graph, page.id)
  }
  return { nodes, widen }
}

describe('a Fill layer with no room', () => {
  test('keeps 1 px along a row', () => {
    const { nodes } = squeezed('HORIZONTAL', [{ layoutGrow: 1 }])
    expect(nodes[0].width).toBe(1)
  })

  test('keeps 1 px across a column', () => {
    const { nodes } = squeezed('VERTICAL', [{ layoutAlignSelf: 'STRETCH' }])
    expect(nodes[0].width).toBe(1)
  })

  test('keeps 1 px in a grid cell', () => {
    const { nodes } = squeezed('GRID', [{ layoutAlignSelf: 'STRETCH', layoutGrow: 1 }])
    expect(nodes[0].width).toBe(1)
  })

  test('in a grid cell, its own minimum takes the place of 1 px, even a smaller one', () => {
    const fill = { layoutAlignSelf: 'STRETCH', layoutGrow: 1 } as const
    expect(squeezed('GRID', [{ ...fill, minWidth: 50 }]).nodes[0].width).toBe(50)
    expect(squeezed('GRID', [{ ...fill, minWidth: 0.5 }]).nodes[0].width).toBe(0.5)
  })

  test('in a grid cell, its own maximum caps the width it fills', () => {
    const { nodes, widen } = squeezed('GRID', [
      { layoutAlignSelf: 'STRETCH', layoutGrow: 1, maxWidth: 100 }
    ])
    widen()
    expect(nodes[0].width).toBe(100)
  })

  test('each of two Fill siblings keeps 1 px, past the parent’s room', () => {
    const { nodes } = squeezed('HORIZONTAL', [{ layoutGrow: 1 }, { layoutGrow: 1 }])
    expect(nodes.map((node) => [node.x, node.width])).toEqual([
      [16, 1],
      [17, 1]
    ])
  })

  test('keeps 1 px over a smaller minimum of its own', () => {
    const { nodes } = squeezed('HORIZONTAL', [{ layoutGrow: 1, minWidth: 0.5 }])
    expect(nodes[0].width).toBe(1)
  })

  test('a Fill line fills its row again once the row has room', () => {
    const { nodes, widen } = squeezed('HORIZONTAL', [{ layoutGrow: 1, height: 0 }], 'LINE')
    expect(nodes[0].width).toBe(1)
    widen()
    expect(nodes[0].width).toBe(268)
  })
})

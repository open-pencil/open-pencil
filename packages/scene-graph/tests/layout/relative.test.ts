import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  axisSizing,
  axisSizingUpdates,
  layoutSizing,
  layoutSizingUpdates,
  parseRelativeSize,
  relativeSizeError
} from '@open-pencil/scene-graph/layout'

function tree() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const viewport = graph.createNode('FRAME', page.id, { width: 1000, height: 800 })
  const parent = graph.createNode('FRAME', viewport.id, {
    width: 400,
    height: 200,
    layoutMode: 'HORIZONTAL',
    paddingLeft: 50,
    paddingRight: 50
  })
  const child = graph.createNode('RECTANGLE', parent.id, { width: 150, height: 40, layoutGrow: 1 })
  return { graph, page, viewport, parent, child }
}

describe('relative sizes', () => {
  test('a share reads as CSS writes it, vw only for a width and vh only for a height', () => {
    expect(parseRelativeSize('50%', 'HORIZONTAL')).toEqual({ percent: 50, basis: 'PARENT' })
    expect(parseRelativeSize(' 100vw ', 'HORIZONTAL')).toEqual({ percent: 100, basis: 'VIEWPORT' })
    expect(parseRelativeSize('25vh', 'VERTICAL')).toEqual({ percent: 25, basis: 'VIEWPORT' })
    expect(parseRelativeSize('25vh', 'HORIZONTAL')).toBeNull()
    expect(parseRelativeSize('-5%', 'HORIZONTAL')).toBeNull()
    expect(parseRelativeSize('12px', 'HORIZONTAL')).toBeNull()
    expect(parseRelativeSize('calc(100% - 24px)', 'HORIZONTAL')).toBeNull()
  })

  test('relative keeps the layer at its size, as a share inside the padding, and stops filling', () => {
    const { graph, child } = tree()
    const updates = axisSizingUpdates(graph, child, 'HORIZONTAL', 'RELATIVE')
    expect(updates).toMatchObject({
      layoutGrow: 0,
      relativeWidth: { percent: 50, basis: 'PARENT' },
      width: 150
    })
    graph.updateNode(child.id, updates)
    expect(axisSizing(graph, child, 'HORIZONTAL')).toBe('RELATIVE')
    // Figma reads it as fixed.
    expect(layoutSizing(graph, child, 'HORIZONTAL')).toBe('FIXED')
  })

  test('switching basis keeps the size; Figma sizing, or Fixed, leaves the share behind', () => {
    const { graph, child } = tree()
    graph.updateNode(child.id, axisSizingUpdates(graph, child, 'HORIZONTAL', 'RELATIVE'))
    graph.updateNode(
      child.id,
      axisSizingUpdates(graph, child, 'HORIZONTAL', 'RELATIVE', 'VIEWPORT')
    )
    expect(child.relativeWidth).toEqual({ percent: 15, basis: 'VIEWPORT' })
    expect(layoutSizingUpdates(graph, child, 'HORIZONTAL', 'FILL')).toMatchObject({
      layoutGrow: 1,
      relativeWidth: null
    })
    expect(axisSizingUpdates(graph, child, 'HORIZONTAL', 'FIXED')).toEqual({ relativeWidth: null })
  })

  test('a top-level layer has no viewport, and a layer in a group no parent box', () => {
    const { graph, page, viewport, child } = tree()
    expect(relativeSizeError(graph, viewport, 'VIEWPORT')).toBeDefined()
    expect(relativeSizeError(graph, viewport, 'PARENT')).toBeDefined()
    expect(relativeSizeError(graph, child, 'VIEWPORT')).toBeUndefined()
    const group = graph.createNode('GROUP', page.id, {})
    const grouped = graph.createNode('RECTANGLE', group.id, {})
    expect(relativeSizeError(graph, grouped, 'PARENT')).toBeDefined()
  })
})

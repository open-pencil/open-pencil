import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  axisSizing,
  axisSizingUpdates,
  layoutSizing,
  layoutSizingUpdates,
  MAX_LAYOUT_LENGTH,
  parseRelativeSize,
  relativeSizeError,
  relativeSizeUpdates,
  resolveRelativeSize
} from '@open-pencil/scene-graph/layout'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges
} from '@open-pencil/scene-graph/resize'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'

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

  test('a share replaces the variable bound to its size', () => {
    const { graph, child } = tree()
    const collection = graph.createCollection('Sizes')
    const size = graph.createVariable('Card width', 'FLOAT', collection.id, 150)
    graph.bindVariable(child.id, 'width', size.id)
    graph.updateNode(child.id, axisSizingUpdates(graph, child, 'HORIZONTAL', 'RELATIVE'))
    expect(child.boundVariables.width).toBeUndefined()
    size.valuesByMode[collection.defaultModeId] = 220
    reconcileVariableBindings(graph)
    expect([child.width, child.relativeWidth?.percent]).toEqual([150, 50])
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

  test.each(['GROUP', 'SECTION'] as const)(
    'only a top-level frame is a viewport, not a top-level %s around one',
    (type) => {
      const { graph, page } = tree()
      const around = graph.createNode(type, page.id, { width: 600, height: 400 })
      const card = graph.createNode('FRAME', around.id, { width: 300, height: 200 })
      const inside = graph.createNode('RECTANGLE', card.id, { width: 100, height: 50 })
      expect(relativeSizeError(graph, inside, 'VIEWPORT')).toBeDefined()
      expect(relativeSizeError(graph, inside, 'PARENT')).toBeUndefined()
      expect(axisSizingUpdates(graph, inside, 'HORIZONTAL', 'RELATIVE', 'VIEWPORT')).toEqual({})
    }
  )

  test('a layer in a grid cell or inside an instance takes no share of its parent', () => {
    const { graph, viewport } = tree()
    const grid = graph.createNode('FRAME', viewport.id, { layoutMode: 'GRID' })
    const cell = graph.createNode('RECTANGLE', grid.id, {})
    expect(relativeSizeError(graph, cell, 'PARENT')).toBeDefined()
    expect(relativeSizeError(graph, cell, 'VIEWPORT')).toBeUndefined()
    const instance = graph.createNode('INSTANCE', viewport.id, {})
    const inside = graph.createNode('RECTANGLE', instance.id, {})
    expect(relativeSizeError(graph, inside, 'VIEWPORT')).toBeDefined()
    expect(relativeSizeError(graph, instance, 'PARENT')).toBeUndefined()
  })

  test('a share resolves within the largest length layout writes', () => {
    expect(resolveRelativeSize({ percent: 10_000, basis: 'PARENT' }, 20_000)).toBe(
      MAX_LAYOUT_LENGTH
    )
  })

  test('auto-width text in a frame without auto layout stops hugging the axis it shares', () => {
    const { graph, viewport } = tree()
    const text = graph.createNode('TEXT', viewport.id, {
      width: 80,
      textAutoResize: 'WIDTH_AND_HEIGHT'
    })
    expect(
      relativeSizeUpdates(graph, text, 'HORIZONTAL', { percent: 50, basis: 'PARENT' })
    ).toMatchObject({ textAutoResize: 'HEIGHT', width: 500 })
  })
})

describe('relative sizes as their basis resizes', () => {
  function resized(
    graph: SceneGraph,
    rootId: string,
    before: { width: number; height: number },
    after: { width: number; height: number }
  ) {
    const inside = collectResizeDescendants(graph, rootId) ?? new Map()
    return computeConstrainedResizeChanges(graph, rootId, before, after, inside)
  }

  test('a stretched share stays at the edge it is pinned to as the parent shrinks', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 100 })
    const child = graph.createNode('RECTANGLE', frame.id, {
      width: 100,
      height: 20,
      horizontalConstraint: 'STRETCH',
      relativeWidth: { percent: 25, basis: 'PARENT' }
    })
    const change = resized(graph, frame.id, frame, { width: 50, height: 100 }).get(child.id)
    expect(change).toMatchObject({ x: 0, width: 12.5 })
    expect(change?.flipX ?? false).toBe(false)
  })

  test('a locked ratio follows the one axis that is a share', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 200, height: 200 })
    const child = graph.createNode('RECTANGLE', frame.id, {
      width: 100,
      height: 50,
      targetAspectRatio: { x: 2, y: 1 },
      horizontalConstraint: 'STRETCH',
      verticalConstraint: 'MIN',
      relativeWidth: { percent: 50, basis: 'PARENT' }
    })
    const change = resized(graph, frame.id, frame, { width: 300, height: 200 }).get(child.id)
    expect(change).toMatchObject({ width: 150, height: 75 })
  })

  test('the axis a locked ratio sizes lets go of a stretch that turned it over', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 200, height: 200 })
    const child = graph.createNode('RECTANGLE', frame.id, {
      width: 100,
      height: 50,
      targetAspectRatio: { x: 2, y: 1 },
      horizontalConstraint: 'MIN',
      verticalConstraint: 'STRETCH',
      relativeWidth: { percent: 50, basis: 'PARENT' }
    })
    const change = resized(graph, frame.id, frame, { width: 300, height: 10 }).get(child.id)
    expect(change).toMatchObject({ y: 0, width: 150, height: 75 })
    expect(change?.flipY ?? false).toBe(false)
  })

  test('the axis a locked ratio sizes stays within layout bounds', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 200, height: 200 })
    const child = graph.createNode('RECTANGLE', frame.id, {
      width: 100,
      height: 12_800,
      targetAspectRatio: { x: 1, y: 128 },
      relativeWidth: { percent: 10_000, basis: 'PARENT' }
    })
    const change = resized(graph, frame.id, frame, { width: 20_000, height: 200 }).get(child.id)
    expect(change).toMatchObject({ width: MAX_LAYOUT_LENGTH, height: MAX_LAYOUT_LENGTH })
  })

  test('a share of the viewport keeps its size as a frame inside the viewport resizes', () => {
    const graph = new SceneGraph()
    const viewport = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 400 })
    const nested = graph.createNode('FRAME', viewport.id, { width: 200, height: 200 })
    const child = graph.createNode('RECTANGLE', nested.id, {
      width: 200,
      height: 20,
      horizontalConstraint: 'SCALE',
      relativeWidth: { percent: 50, basis: 'VIEWPORT' }
    })
    const change = resized(graph, nested.id, nested, { width: 300, height: 200 }).get(child.id)
    expect(change).toMatchObject({ width: 200 })
  })

  test('a layer in a group takes its share of the viewport', () => {
    const graph = new SceneGraph()
    const viewport = graph.createNode('FRAME', graph.getPages()[0].id, { width: 1000, height: 400 })
    const group = graph.createNode('GROUP', viewport.id, { width: 100, height: 20 })
    const child = graph.createNode('RECTANGLE', group.id, {
      width: 100,
      height: 20,
      relativeWidth: { percent: 10, basis: 'VIEWPORT' }
    })
    const change = resized(graph, viewport.id, viewport, { width: 1200, height: 400 }).get(child.id)
    expect(change).toMatchObject({ width: 120 })
  })
})

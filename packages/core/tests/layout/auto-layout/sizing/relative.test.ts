import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import {
  computeConstrainedResizeChanges,
  createResizeSnapshot
} from '@open-pencil/scene-graph/resize'

import { FigmaAPI } from '#core/figma-api'
import { computeAllLayouts } from '#core/layout'

function page(layoutMode: SceneNode['layoutMode'], fields: Partial<SceneNode> = {}) {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const viewport = graph.createNode('FRAME', pageId, { width: 1200, height: 800 })
  const parent = graph.createNode('FRAME', viewport.id, {
    width: 400,
    height: 300,
    layoutMode,
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    ...fields
  })
  const lay = () => computeAllLayouts(graph, pageId)
  return { graph, viewport, parent, lay }
}

describe('a relative size in auto layout', () => {
  test('takes its share of the parent inside its padding, and follows it', () => {
    const { graph, parent, lay } = page('HORIZONTAL', { paddingLeft: 20, paddingRight: 80 })
    const child = graph.createNode('RECTANGLE', parent.id, {
      width: 10,
      height: 10,
      relativeWidth: { percent: 50, basis: 'PARENT' },
      relativeHeight: { percent: 25, basis: 'PARENT' }
    })
    lay()
    expect(graph.getNode(child.id)).toMatchObject({ width: 150, height: 75 })

    graph.updateNode(parent.id, { width: 700 })
    lay()
    expect(graph.getNode(child.id)?.width).toBe(300)
  })

  test('takes its share of the viewport, the top-level frame', () => {
    const { graph, parent, lay } = page('VERTICAL')
    const child = graph.createNode('RECTANGLE', parent.id, {
      width: 10,
      height: 10,
      relativeWidth: { percent: 50, basis: 'VIEWPORT' }
    })
    lay()
    expect(graph.getNode(child.id)?.width).toBe(600)
  })

  test('an absolute child measures the whole parent as it resizes, as CSS does', () => {
    const { graph, parent, lay } = page('VERTICAL', { paddingLeft: 50, paddingRight: 50 })
    const child = graph.createNode('RECTANGLE', parent.id, {
      width: 200,
      height: 10,
      layoutPositioning: 'ABSOLUTE',
      relativeWidth: { percent: 50, basis: 'PARENT' }
    })
    lay()
    new FigmaAPI(graph).getNodeById(parent.id)?.resize(600, 300)
    expect(graph.getNode(child.id)?.width).toBe(300)
  })

  test('in a grid cell it measures the cell, as CSS does', () => {
    const { graph, parent, lay } = page('GRID', {
      gridTemplateColumns: [
        { sizing: 'FIXED', value: 100 },
        { sizing: 'FR', value: 1 }
      ]
    })
    const child = graph.createNode('RECTANGLE', parent.id, {
      width: 10,
      height: 10,
      relativeWidth: { percent: 50, basis: 'PARENT' }
    })
    lay()
    expect(graph.getNode(child.id)?.width).toBe(50)
  })
})

describe('a relative size under a frame without auto layout', () => {
  test('takes its share as the parent resizes, keeping the edge its constraint pins', () => {
    const { graph, parent } = page('NONE')
    const child = graph.createNode('RECTANGLE', parent.id, {
      x: 300,
      width: 100,
      height: 10,
      horizontalConstraint: 'MAX',
      relativeWidth: { percent: 25, basis: 'PARENT' }
    })
    const originals = new Map([[child.id, createResizeSnapshot(child)]])
    const changes = computeConstrainedResizeChanges(
      graph,
      parent.id,
      { width: 400, height: 300 },
      { width: 800, height: 300 },
      originals
    )
    // Right edge pinned 0 from the parent's right edge; a quarter of 800 wide.
    expect(changes.get(child.id)).toMatchObject({ x: 600, width: 200 })
  })
})

import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { getNodeWorldBounds } from '@open-pencil/scene-graph/coordinate'
import { MAX_LAYOUT_LENGTH } from '@open-pencil/scene-graph/layout'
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

  test('a share a grid child holds measures its cell, as CSS does', () => {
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

describe('a relative size in auto layout, turned or deeper in the viewport', () => {
  test('a child turned a quarter takes its share along its own width', () => {
    const { graph, parent, lay } = page('HORIZONTAL')
    const child = graph.createNode('RECTANGLE', parent.id, {
      width: 10,
      height: 20,
      rotation: 90,
      relativeWidth: { percent: 25, basis: 'PARENT' }
    })
    lay()
    expect(graph.getNode(child.id)?.width).toBe(100)
    graph.updateNode(parent.id, { width: 800 })
    lay()
    expect(graph.getNode(child.id)?.width).toBe(200)
  })

  test('a child turned at an angle takes its share on its own axes, and the row stacks its bounds', () => {
    const { graph, parent, lay } = page('HORIZONTAL')
    const child = graph.createNode('RECTANGLE', parent.id, {
      width: 100,
      height: 100,
      rotation: 45,
      relativeWidth: { percent: 50, basis: 'PARENT' }
    })
    const next = graph.createNode('RECTANGLE', parent.id, { width: 10, height: 10 })
    lay()
    expect(graph.getNode(child.id)).toMatchObject({ width: 200, height: 100 })
    expect(graph.getNode(next.id)?.x).toBeCloseTo(300 / Math.SQRT2, 2)
  })

  test('a locked child turned at an angle carries its one share to its other side', () => {
    const { graph, parent, lay } = page('HORIZONTAL')
    const child = graph.createNode('RECTANGLE', parent.id, {
      width: 100,
      height: 50,
      rotation: 30,
      targetAspectRatio: { x: 2, y: 1 },
      relativeWidth: { percent: 50, basis: 'PARENT' }
    })
    lay()
    expect(graph.getNode(child.id)).toMatchObject({ width: 200, height: 100 })
  })

  test('a locked child turned at an angle carries its share within its maximum', () => {
    const { graph, parent, lay } = page('HORIZONTAL')
    const child = graph.createNode('RECTANGLE', parent.id, {
      width: 100,
      height: 50,
      rotation: 30,
      targetAspectRatio: { x: 2, y: 1 },
      relativeWidth: { percent: 50, basis: 'PARENT' },
      maxWidth: 100
    })
    lay()
    expect(graph.getNode(child.id)).toMatchObject({ width: 100, height: 50 })
  })

  test('a child turned at an angle is placed at the size its row made room for', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const viewport = graph.createNode('FRAME', pageId, {
      width: 400,
      height: 300,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED'
    })
    const child = graph.createNode('RECTANGLE', viewport.id, {
      width: 100,
      height: 100,
      rotation: 45,
      relativeWidth: { percent: 25, basis: 'VIEWPORT' }
    })
    const next = graph.createNode('RECTANGLE', viewport.id, { width: 700, height: 10 })
    computeAllLayouts(graph, pageId)
    const laid = graph.getNode(child.id)
    if (!laid) throw new Error('No child')
    const bounds = getNodeWorldBounds({ ...laid, x: 0, y: 0 })
    expect(graph.getNode(next.id)?.x).toBeCloseTo(bounds.width, 2)
  })

  test('a share in a grid cell sizes the cell as the size it takes', () => {
    const grid = (shared: boolean) => {
      const graph = new SceneGraph()
      const pageId = graph.getPages()[0].id
      const viewport = graph.createNode('FRAME', pageId, { width: 1200, height: 800 })
      const frame = graph.createNode('FRAME', viewport.id, {
        width: 1000,
        height: 400,
        layoutMode: 'GRID',
        gridTemplateColumns: [
          { sizing: 'AUTO', value: 0 },
          { sizing: 'AUTO', value: 0 }
        ],
        gridTemplateRows: [{ sizing: 'AUTO', value: 0 }]
      })
      graph.createNode('RECTANGLE', frame.id, {
        width: shared ? 100 : 300,
        height: 100,
        rotation: 45,
        relativeWidth: shared ? { percent: 25, basis: 'VIEWPORT' } : null,
        gridPosition: { column: 1, row: 1, columnSpan: 1, rowSpan: 1 }
      })
      const next = graph.createNode('RECTANGLE', frame.id, {
        width: 50,
        height: 50,
        gridPosition: { column: 2, row: 1, columnSpan: 1, rowSpan: 1 }
      })
      computeAllLayouts(graph, pageId)
      const x = graph.getNode(next.id)?.x
      if (x === undefined) throw new Error('No next cell')
      return x
    }
    expect(grid(true)).toBeCloseTo(grid(false), 2)
  })

  test('a child turned a quarter follows a parent layout resizes in the same pass', () => {
    const { graph, parent, lay } = page('HORIZONTAL')
    const middle = graph.createNode('FRAME', parent.id, {
      width: 200,
      height: 100,
      layoutGrow: 1,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED'
    })
    graph.createNode('RECTANGLE', parent.id, { width: 200, height: 10 })
    const child = graph.createNode('RECTANGLE', middle.id, {
      width: 10,
      height: 20,
      rotation: 90,
      relativeWidth: { percent: 50, basis: 'PARENT' }
    })
    lay()
    graph.updateNode(parent.id, { width: 800 })
    lay()
    expect(graph.getNode(middle.id)?.width).toBe(600)
    expect(graph.getNode(child.id)?.width).toBe(300)
  })

  test('a locked child turned a quarter stops its ratio side at its own maximum', () => {
    const { graph, parent, lay } = page('HORIZONTAL')
    const child = graph.createNode('RECTANGLE', parent.id, {
      width: 100,
      height: 50,
      rotation: 90,
      targetAspectRatio: { x: 2, y: 1 },
      relativeWidth: { percent: 50, basis: 'PARENT' },
      maxWidth: 300,
      maxHeight: 40
    })
    lay()
    expect(graph.getNode(child.id)?.height).toBe(40)
  })

  test('a share of the viewport inside a frame that keeps its size follows a hugging viewport', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const viewport = graph.createNode('FRAME', pageId, {
      width: 400,
      height: 100,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED'
    })
    const box = graph.createNode('FRAME', viewport.id, { width: 100, height: 100 })
    const filler = graph.createNode('RECTANGLE', viewport.id, { width: 300, height: 10 })
    const share = graph.createNode('RECTANGLE', box.id, {
      width: 100,
      height: 10,
      relativeWidth: { percent: 25, basis: 'VIEWPORT' }
    })
    computeAllLayouts(graph, pageId)
    expect(graph.getNode(viewport.id)?.width).toBe(400)
    graph.updateNode(filler.id, { width: 700 })
    computeAllLayouts(graph, pageId)
    expect(graph.getNode(viewport.id)?.width).toBe(800)
    expect(graph.getNode(share.id)?.width).toBe(200)
  })

  test('a locked share keeps its ratio, and an auto layout share lays out again', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const viewport = graph.createNode('FRAME', pageId, {
      width: 400,
      height: 100,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED'
    })
    const box = graph.createNode('FRAME', viewport.id, { width: 100, height: 100 })
    const filler = graph.createNode('RECTANGLE', viewport.id, { width: 300, height: 10 })
    const locked = graph.createNode('RECTANGLE', box.id, {
      width: 100,
      height: 50,
      targetAspectRatio: { x: 2, y: 1 },
      relativeWidth: { percent: 25, basis: 'VIEWPORT' }
    })
    const row = graph.createNode('FRAME', box.id, {
      width: 100,
      height: 20,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED',
      relativeWidth: { percent: 25, basis: 'VIEWPORT' }
    })
    const fill = graph.createNode('RECTANGLE', row.id, { width: 100, height: 10, layoutGrow: 1 })
    computeAllLayouts(graph, pageId)
    graph.updateNode(filler.id, { width: 700 })
    computeAllLayouts(graph, pageId)
    expect(graph.getNode(locked.id)).toMatchObject({ width: 200, height: 100 })
    expect(graph.getNode(fill.id)?.width).toBe(200)
  })

  test.each(['HORIZONTAL', 'VERTICAL'] as const)(
    'a locked layer in a %s row keeps its ratio as its one share follows the parent',
    (layoutMode) => {
      const { graph, parent, lay } = page(layoutMode)
      const child = graph.createNode('RECTANGLE', parent.id, {
        width: 200,
        height: 100,
        targetAspectRatio: { x: 2, y: 1 },
        relativeWidth: { percent: 50, basis: 'PARENT' }
      })
      lay()
      graph.updateNode(parent.id, { width: 600 })
      lay()
      expect(graph.getNode(child.id)).toMatchObject({ width: 300, height: 150 })
    }
  )

  test.each([undefined, 500_000])(
    'a locked layer whose ratio outgrows the layout bound stops at it, or its own maximum %p',
    (maxHeight) => {
      const { graph, parent, lay } = page('HORIZONTAL', { width: 20_000 })
      const child = graph.createNode('RECTANGLE', parent.id, {
        width: 100,
        height: 12_800,
        targetAspectRatio: { x: 1, y: 128 },
        relativeWidth: { percent: 50, basis: 'PARENT' },
        maxHeight: maxHeight ?? null
      })
      lay()
      expect(graph.getNode(child.id)?.height).toBe(maxHeight ?? MAX_LAYOUT_LENGTH)
    }
  )

  test.each([undefined, 500_000])(
    'a share past the layout bound stops at it, or at its own maximum %p',
    (maxWidth) => {
      const { graph, parent, lay } = page('HORIZONTAL', { width: 20_000 })
      const child = graph.createNode('RECTANGLE', parent.id, {
        width: 10,
        height: 10,
        relativeWidth: { percent: 10_000, basis: 'PARENT' },
        maxWidth: maxWidth ?? null
      })
      lay()
      expect(graph.getNode(child.id)?.width).toBe(maxWidth ?? MAX_LAYOUT_LENGTH)
    }
  )

  test('a locked layer with a share on each side keeps both as the viewport grows', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const viewport = graph.createNode('FRAME', pageId, {
      width: 400,
      height: 100,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED'
    })
    const box = graph.createNode('FRAME', viewport.id, { width: 200, height: 100 })
    const filler = graph.createNode('RECTANGLE', viewport.id, { width: 200, height: 10 })
    const both = graph.createNode('RECTANGLE', box.id, {
      width: 100,
      height: 50,
      targetAspectRatio: { x: 2, y: 1 },
      relativeWidth: { percent: 25, basis: 'VIEWPORT' },
      relativeHeight: { percent: 50, basis: 'PARENT' }
    })
    computeAllLayouts(graph, pageId)
    graph.updateNode(filler.id, { width: 600 })
    computeAllLayouts(graph, pageId)
    expect(graph.getNode(both.id)).toMatchObject({ width: 200, height: 50 })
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

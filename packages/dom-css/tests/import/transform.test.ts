import { describe, expect, test } from 'bun:test'

import { applyCSSTransforms } from '#dom-css/import/scene-graph'

import { SceneGraph } from '@open-pencil/scene-graph'

describe('applying CSS transforms', () => {
  test('a layer a transform moves takes its grid parent out of grid layout', () => {
    const graph = new SceneGraph()
    const grid = graph.createNode('FRAME', graph.getPages()[0].id, {
      layoutMode: 'GRID',
      width: 100,
      height: 20
    })
    const moved = graph.createNode('FRAME', grid.id, { x: 0, width: 50, height: 20 })
    const still = graph.createNode('FRAME', grid.id, { x: 50, width: 50, height: 20 })

    applyCSSTransforms(graph, new Map([[moved.id, { translate: '5px 0' }]]))

    expect(grid.layoutMode).toBe('NONE')
    expect([moved.x, still.x]).toEqual([5, 50])
  })

  test('a turn about the center keeps the grid', () => {
    const graph = new SceneGraph()
    const grid = graph.createNode('FRAME', graph.getPages()[0].id, { layoutMode: 'GRID' })
    const turned = graph.createNode('FRAME', grid.id, { width: 50, height: 20 })

    applyCSSTransforms(graph, new Map([[turned.id, { rotate: '45deg' }]]))

    expect(grid.layoutMode).toBe('GRID')
    expect(turned.rotation).toBeCloseTo(45)
  })

  test('a turn reads in whole degrees, not as the float its matrix rounds to', () => {
    const graph = new SceneGraph()
    const turned = graph.createNode('FRAME', graph.getPages()[0].id, { width: 10, height: 10 })

    applyCSSTransforms(graph, new Map([[turned.id, { rotate: '45deg' }]]))

    expect(turned.rotation).toBe(45)
  })

  test("a layer narrower than its element moves and turns by the element's box", () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    // A balanced heading's 300px of lines, centered in its 400px element.
    const centered = graph.createNode('TEXT', page, { x: 50, width: 300, height: 40 })
    // The same lines at the element's left, which a half turn takes to its right.
    const left = graph.createNode('TEXT', page, { x: 0, width: 300, height: 40 })
    const element = { x: 0, y: 0, width: 400, height: 40 }
    const lines = (x: number) => ({ box: { x, y: 0, width: 300, height: 40 }, lines: 2, element })

    applyCSSTransforms(
      graph,
      new Map([
        [centered.id, { translate: '-50% 0', captured: lines(50) }],
        [left.id, { rotate: '180deg', captured: lines(0) }]
      ])
    )

    expect(centered.x).toBe(-150)
    expect(left.x).toBeCloseTo(100)
  })

  test('a turn out of the plane is the 3D transform of the layer, and its layout stays', () => {
    const graph = new SceneGraph()
    const row = graph.createNode('FRAME', graph.getPages()[0].id, { layoutMode: 'HORIZONTAL' })
    const turned = graph.createNode('FRAME', row.id, { width: 100, height: 50 })

    applyCSSTransforms(
      graph,
      new Map([[turned.id, { transform: 'rotateX(20deg)', origin: '0% 100%', backface: 'hidden' }]])
    )

    expect(row.layoutMode).toBe('HORIZONTAL')
    expect(turned).toMatchObject({
      x: 0,
      y: 0,
      transform3d: { type: 'FIXED_ORDER', rotateX: 20, backfaceVisible: false },
      transformOrigin: { x: { unit: 'PERCENT', value: 0 }, y: { unit: 'PERCENT', value: 100 } }
    })
  })

  test('a move after the turn places the layer and turns it about the same point', () => {
    const graph = new SceneGraph()
    const turned = graph.createNode('FRAME', graph.getPages()[0].id, { width: 100, height: 50 })

    applyCSSTransforms(
      graph,
      new Map([[turned.id, { transform: 'rotateY(40deg) translateX(30px)' }]])
    )

    expect(turned).toMatchObject({
      x: 30,
      transform3d: { rotateY: 40 },
      transformOrigin: { x: { unit: 'PIXELS', value: 20 }, y: { unit: 'PIXELS', value: 25 } }
    })
  })
})

import { afterEach, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  boundEndpoint,
  connectorRoute,
  createConnector,
  freeEndpoint,
  layoutConnector
} from '@open-pencil/scene-graph/connectors'
import {
  getAxisAlignedBoundsInParent,
  getAxisAlignedWorldBounds
} from '@open-pencil/scene-graph/coordinate'
import {
  fitBooleansAroundLayers,
  fitEnclosingGroups,
  installBooleanMeasurer,
  undoGroupFit,
  type BooleanMeasurer
} from '@open-pencil/scene-graph/group-bounds'
import { isEmptyBoolean } from '@open-pencil/scene-graph/layout'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'
import { polygonBlob } from '@open-pencil/test-support/geometry'

// Live Figma 126: a group holding a rectangle, then a mask ellipse, then a larger rectangle
// measures 0,0 150×150, and moving the masked rectangle leaves it unchanged.
test('a group with a mask spans the layers below the mask and the mask', () => {
  const graph = new SceneGraph()
  const group = graph.createNode('GROUP', graph.getPages()[0].id, { width: 1, height: 1 })
  graph.createNode('RECTANGLE', group.id, { x: 0, y: 0, width: 20, height: 20 })
  graph.createNode('ELLIPSE', group.id, { x: 100, y: 100, width: 50, height: 50, isMask: true })
  const masked = graph.createNode('RECTANGLE', group.id, { x: 50, y: 50, width: 200, height: 200 })

  fitEnclosingGroups(graph, [group.id])
  const bounds = () => {
    const { x, y, width, height } = graph.getNode(group.id) ?? group
    return { x, y, width, height }
  }
  expect(bounds()).toEqual({ x: 0, y: 0, width: 150, height: 150 })

  graph.updateNode(masked.id, { x: 300, y: 300 })
  fitEnclosingGroups(graph, [group.id])
  expect(bounds()).toEqual({ x: 0, y: 0, width: 150, height: 150 })
})

function worldBox(graph: SceneGraph, id: string) {
  const node = graph.getNode(id)
  if (!node) throw new Error('missing layer')
  return getAxisAlignedWorldBounds(node, graph)
}

function expectBox(actual: Rect, expected: Rect) {
  expect(actual.x).toBeCloseTo(expected.x, 6)
  expect(actual.y).toBeCloseTo(expected.y, 6)
  expect(actual.width).toBeCloseTo(expected.width, 6)
  expect(actual.height).toBeCloseTo(expected.height, 6)
}

/** A group turned 30° holding two rectangles, the second moved out past the group's corner. */
function rotatedGroup(transform: { rotation?: number; flipX?: boolean; flipY?: boolean }) {
  const graph = new SceneGraph()
  const group = graph.createNode('GROUP', graph.getPages()[0].id, {
    x: 100,
    y: 100,
    width: 100,
    height: 50,
    ...transform
  })
  const a = graph.createNode('RECTANGLE', group.id, { x: 0, y: 0, width: 50, height: 50 })
  const b = graph.createNode('RECTANGLE', group.id, { x: 120, y: 60, width: 40, height: 30 })
  return { graph, group: group.id, a: a.id, b: b.id }
}

for (const [name, transform] of [
  ['rotated', { rotation: 30 }],
  ['flipped', { flipX: true }],
  ['rotated and flipped', { rotation: -20, flipY: true }]
] as const) {
  test(`a ${name} group fits its children in its own frame and keeps them in place`, () => {
    const { graph, group, a, b } = rotatedGroup(transform)
    const before = { a: worldBox(graph, a), b: worldBox(graph, b) }

    expect(fitEnclosingGroups(graph, [group])).not.toBeNull()
    const fitted = graph.getNode(group)
    if (!fitted) throw new Error('missing group')
    // The children's bounds in the group's frame: (0,0)…(160,90), so the group starts at their corner.
    expect(fitted.width).toBeCloseTo(160, 6)
    expect(fitted.height).toBeCloseTo(90, 6)
    expect(fitted.rotation).toBe(transform.rotation ?? 0)
    expectBox(getAxisAlignedBoundsInParent([...graph.getChildren(group)], group, graph), {
      x: 0,
      y: 0,
      width: 160,
      height: 90
    })
    expectBox(worldBox(graph, a), before.a)
    expectBox(worldBox(graph, b), before.b)
  })
}

test('a rotated group whose children start off its corner keeps them in place', () => {
  const { graph, group, a, b } = rotatedGroup({ rotation: 30 })
  graph.updateNode(a, { x: 30, y: 20 })
  const before = { a: worldBox(graph, a), b: worldBox(graph, b) }

  expect(fitEnclosingGroups(graph, [group])).not.toBeNull()
  // The children's bounds in the group's frame, (30,20)…(160,90), now start at its corner.
  expectBox(getAxisAlignedBoundsInParent([...graph.getChildren(group)], group, graph), {
    x: 0,
    y: 0,
    width: 130,
    height: 70
  })
  expectBox(worldBox(graph, a), before.a)
  expectBox(worldBox(graph, b), before.b)
})

test('a fitted rotated group fits again without change', () => {
  for (const rotation of [17, 30, 45, 123]) {
    const { graph, group, b } = rotatedGroup({ rotation })
    graph.updateNode(b, { rotation: 13 })
    fitEnclosingGroups(graph, [group])
    // Its frame leaves rounding residue in the children's bounds; that is no change.
    expect(fitEnclosingGroups(graph, [group])).toBeNull()
  }
})

test('fitting a rotated group can be undone', () => {
  const { graph, group, b } = rotatedGroup({ rotation: 30 })
  const original = { ...graph.getNode(group) }
  const fit = fitEnclosingGroups(graph, [group])
  if (!fit) throw new Error('expected a fit')
  undoGroupFit(graph, fit)
  expect(graph.getNode(group)?.width).toBe(original.width)
  expect(graph.getNode(group)?.x).toBe(original.x)
  expect(graph.getNode(b)?.x).toBe(120)
})

test("a connector's free end stays put on the canvas as its group refits, and comes back on undo", () => {
  const graph = new SceneGraph()
  const group = graph.createNode('GROUP', graph.getPages()[0].id, { width: 400, height: 400 })
  const rect = graph.createNode('RECTANGLE', group.id, { width: 100, height: 100 })
  const connector = createConnector(graph, group.id, {
    start: boundEndpoint(rect.id),
    end: freeEndpoint(300, 300)
  })
  layoutConnector(graph, connector)
  fitEnclosingGroups(graph, [group.id])
  const freeEnd = () => {
    const at = graph.getNode(group.id) ?? group
    const node = graph.getNode(connector.id)
    const end = node ? connectorRoute(graph, node)?.end.point : undefined
    return end && { x: at.x + end.x, y: at.y + end.y }
  }
  expect(freeEnd()).toEqual({ x: 300, y: 300 })

  graph.updateNode(rect.id, { x: -100, y: -100 })
  const fit = fitEnclosingGroups(graph, [group.id])
  expect(graph.getNode(group.id)?.x).toBe(-100)
  expect(freeEnd()).toEqual({ x: 300, y: 300 })

  if (fit) undoGroupFit(graph, fit)
  expect(graph.getNode(connector.id)?.connectorEnd?.position).toEqual({ x: 300, y: 300 })
})

test('a boolean with no operands does not pull its group to its corner', () => {
  const graph = new SceneGraph()
  const group = graph.createNode('GROUP', graph.getPages()[0].id, { width: 1, height: 1 })
  graph.createNode('BOOLEAN_OPERATION', group.id, { x: 0, y: 0, width: 0, height: 0 })
  graph.createNode('RECTANGLE', group.id, { x: 40, y: 30, width: 20, height: 10 })

  fitEnclosingGroups(graph, [group.id])
  const { x, y, width, height } = graph.getNode(group.id) ?? group
  expect({ x, y, width, height }).toEqual({ x: 40, y: 30, width: 20, height: 10 })
})

test('a boolean with no operands that keeps its saved fill counts in its group', () => {
  const graph = new SceneGraph()
  const group = graph.createNode('GROUP', graph.getPages()[0].id, { width: 1, height: 1 })
  graph.createNode('BOOLEAN_OPERATION', group.id, {
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    fillGeometry: [
      {
        windingRule: 'NONZERO',
        commandsBlob: polygonBlob([
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 }
        ])
      }
    ]
  })
  graph.createNode('RECTANGLE', group.id, { x: 40, y: 30, width: 20, height: 10 })

  fitEnclosingGroups(graph, [group.id])
  const { x, y, width, height } = graph.getNode(group.id) ?? group
  expect({ x, y, width, height }).toEqual({ x: 0, y: 0, width: 60, height: 40 })
})

// Live Figma, 2026-11-29: a boolean whose operands are all removed stays as 0,0 0×0 in its parent.
test('a boolean that loses its last operand drops its saved fill and box until undone', () => {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const fillGeometry = [
    {
      windingRule: 'NONZERO' as const,
      commandsBlob: polygonBlob([
        { x: 0, y: 0 },
        { x: 40, y: 0 },
        { x: 40, y: 40 }
      ])
    }
  ]
  const boolean = graph.createNode('BOOLEAN_OPERATION', pageId, {
    x: 200,
    y: 100,
    width: 40,
    height: 40,
    fillGeometry
  })
  const operand = graph.createNode('RECTANGLE', boolean.id, { width: 40, height: 40 })
  const placed = () => {
    const { x, y, width, height, fillGeometry: fill } = graph.getNode(boolean.id) ?? boolean
    return { x, y, width, height, fills: fill.length }
  }

  graph.deleteNode(operand.id)
  const fit = expectDefined(fitEnclosingGroups(graph, [boolean.id]), 'fit')

  expect(placed()).toEqual({ x: 0, y: 0, width: 0, height: 0, fills: 0 })
  expect(isEmptyBoolean(graph.getNode(boolean.id) ?? boolean)).toBe(true)
  undoGroupFit(graph, fit)
  expect(placed()).toEqual({ x: 200, y: 100, width: 40, height: 40, fills: 1 })
})

test('an empty boolean mask still hides the layers above it from its group', () => {
  const graph = new SceneGraph()
  const group = graph.createNode('GROUP', graph.getPages()[0].id, { width: 1, height: 1 })
  graph.createNode('RECTANGLE', group.id, { x: 10, y: 10, width: 20, height: 10 })
  graph.createNode('BOOLEAN_OPERATION', group.id, { x: 0, y: 0, width: 0, height: 0, isMask: true })
  graph.createNode('RECTANGLE', group.id, { x: 100, y: 100, width: 20, height: 20 })

  fitEnclosingGroups(graph, [group.id])
  const { x, y, width, height } = graph.getNode(group.id) ?? group
  expect({ x, y, width, height }).toEqual({ x: 10, y: 10, width: 20, height: 10 })
})

test('a boolean with no operands whose saved fill is not finite stays out of its group', () => {
  const graph = new SceneGraph()
  const group = graph.createNode('GROUP', graph.getPages()[0].id, { width: 1, height: 1 })
  graph.createNode('BOOLEAN_OPERATION', group.id, {
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    fillGeometry: [
      {
        windingRule: 'NONZERO',
        commandsBlob: polygonBlob([
          { x: Number.NaN, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 }
        ])
      }
    ]
  })
  graph.createNode('RECTANGLE', group.id, { x: 40, y: 30, width: 20, height: 10 })

  fitEnclosingGroups(graph, [group.id])
  const { x, y, width, height } = graph.getNode(group.id) ?? group
  expect({ x, y, width, height }).toEqual({ x: 40, y: 30, width: 20, height: 10 })
})

test('a boolean with no operands and no size does not pull its group to its corner', () => {
  const graph = new SceneGraph()
  const group = graph.createNode('GROUP', graph.getPages()[0].id, { width: 1, height: 1 })
  graph.createNode('BOOLEAN_OPERATION', group.id, {
    x: 5,
    y: 5,
    width: 0,
    height: 0,
    fillGeometry: [
      {
        windingRule: 'NONZERO',
        commandsBlob: polygonBlob([
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 }
        ])
      }
    ]
  })
  graph.createNode('RECTANGLE', group.id, { x: 40, y: 30, width: 20, height: 10 })

  fitEnclosingGroups(graph, [group.id])
  const { x, y, width, height } = graph.getNode(group.id) ?? group
  expect({ x, y, width, height }).toEqual({ x: 40, y: 30, width: 20, height: 10 })
})

const uninstallMeasurers: Array<() => void> = []

afterEach(() => {
  for (const uninstall of uninstallMeasurers.splice(0)) uninstall()
})

function installed(measurer: BooleanMeasurer): () => void {
  const uninstall = installBooleanMeasurer(measurer)
  uninstallMeasurers.push(uninstall)
  return uninstall
}

/** A subtract whose cutter covers its base's right half: its result is the base's left half. */
function subtraction(graph: SceneGraph, parentId: string) {
  const boolean = graph.createNode('BOOLEAN_OPERATION', parentId, {
    width: 1,
    height: 1,
    booleanOperation: 'SUBTRACT'
  })
  graph.createNode('RECTANGLE', boolean.id, { x: 20, y: 20, width: 40, height: 40 })
  const cutter = graph.createNode('FRAME', boolean.id, { x: 40, y: 20, width: 40, height: 40 })
  return { boolean, cutter }
}

/**
 * Measures a subtract as its base up to where its cutter starts drawing, its own box or, for a
 * frame, its first layer, in the boolean's parent's space.
 */
const leftHalf: BooleanMeasurer = (graph, node) => {
  const base = graph.getNode(node.childIds[0] ?? '')
  const cutter = graph.getNode(node.childIds[1] ?? '')
  if (!base || !cutter) return null
  const [first] = graph.getChildren(cutter.id)
  const cut = cutter.x + (first?.x ?? 0)
  return { x: node.x + base.x, y: node.y + base.y, width: cut - base.x, height: base.height }
}

const placementOf = (graph: SceneGraph, id: string) => {
  const { x, y, width, height } = expectDefined(graph.getNode(id))
  return { x, y, width, height }
}

test('a fit sizes a boolean with the installed measurer until it is uninstalled', () => {
  const graph = new SceneGraph()
  const { boolean } = subtraction(graph, graph.getPages()[0].id)
  const uninstall = installed(leftHalf)

  fitEnclosingGroups(graph, [boolean.id])
  expect(placementOf(graph, boolean.id)).toEqual({ x: 20, y: 20, width: 20, height: 40 })

  uninstall()
  fitEnclosingGroups(graph, [boolean.id])
  expect(placementOf(graph, boolean.id)).toEqual({ x: 20, y: 20, width: 60, height: 40 })
})

test("a fit's own boolean bounds win over the installed measurer", () => {
  const graph = new SceneGraph()
  const { boolean } = subtraction(graph, graph.getPages()[0].id)
  installed(leftHalf)

  fitEnclosingGroups(graph, [boolean.id], { booleanBounds: () => null })
  expect(placementOf(graph, boolean.id)).toEqual({ x: 20, y: 20, width: 60, height: 40 })
})

test('a boolean refits when the layers of a frame it takes as an operand move', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const group = graph.createNode('GROUP', page, { width: 1, height: 1 })
  const { boolean, cutter } = subtraction(graph, group.id)
  const layer = graph.createNode('RECTANGLE', cutter.id, { width: 40, height: 40 })
  installed(leftHalf)
  fitEnclosingGroups(graph, [boolean.id])
  expect(placementOf(graph, group.id)).toEqual({ x: 20, y: 20, width: 20, height: 40 })

  graph.updateNode(layer.id, { x: 10 })
  fitEnclosingGroups(graph, [cutter.id])
  expect(placementOf(graph, group.id)).toEqual({ x: 20, y: 20, width: 30, height: 40 })
})

test('a group around a frame keeps its box when the layers inside the frame move', () => {
  const graph = new SceneGraph()
  const group = graph.createNode('GROUP', graph.getPages()[0].id, { width: 40, height: 40 })
  const frame = graph.createNode('FRAME', group.id, { width: 40, height: 40 })
  const layer = graph.createNode('RECTANGLE', frame.id, { width: 10, height: 10 })
  installed(leftHalf)

  graph.updateNode(layer.id, { x: 200 })
  expect(fitEnclosingGroups(graph, [frame.id])).toBeNull()
  expect(placementOf(graph, group.id)).toEqual({ x: 0, y: 0, width: 40, height: 40 })
})

test('an edit inside a frame operand leaves an outer boolean that auto layout sizes', () => {
  const graph = new SceneGraph()
  const row = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 300,
    height: 100,
    layoutMode: 'HORIZONTAL'
  })
  const outer = graph.createNode('BOOLEAN_OPERATION', row.id, {
    width: 100,
    height: 60,
    booleanOperation: 'SUBTRACT',
    layoutGrow: 1
  })
  graph.createNode('RECTANGLE', outer.id, { width: 100, height: 60 })
  const frame = graph.createNode('FRAME', outer.id, { x: 50, width: 50, height: 60 })
  const { boolean: inner, cutter } = subtraction(graph, frame.id)
  const layer = graph.createNode('RECTANGLE', cutter.id, { width: 40, height: 40 })
  installed(leftHalf)

  graph.updateNode(layer.id, { x: 10 })
  fitBooleansAroundLayers(graph, [layer.id])
  expect(placementOf(graph, inner.id)).toEqual({ x: 20, y: 20, width: 30, height: 40 })
  expect(placementOf(graph, outer.id)).toEqual({ x: 0, y: 0, width: 100, height: 60 })
})

test('an edit inside a boolean changes nothing with no measurer installed', () => {
  const graph = new SceneGraph()
  const { boolean, cutter } = subtraction(graph, graph.getPages()[0].id)
  graph.updateNode(boolean.id, { x: 20, y: 20, width: 20, height: 40 })
  for (const child of graph.getChildren(boolean.id)) {
    graph.updateNode(child.id, { x: child.x - 20, y: child.y - 20 })
  }

  graph.updateNode(cutter.id, { name: 'Cutter' })
  expect(fitBooleansAroundLayers(graph, [cutter.id])).toBeNull()
  expect(placementOf(graph, boolean.id)).toEqual({ x: 20, y: 20, width: 20, height: 40 })
})

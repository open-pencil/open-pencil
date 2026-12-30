import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { computeAllLayouts } from '#core/layout'
import { reconcileVariableLayouts } from '#core/layout/variables'

const STRETCHED_TO_76 = { frame: [0, 0, 76, 76], cover: [0, 0, 76, 76], edge: [75, 0, 1, 76] }

type Holder = 'GROUP' | 'BOOLEAN_OPERATION'

function boxOf(node: SceneNode): number[] {
  return [node.x, node.y, node.width, node.height]
}

function filledFrame(graph: SceneGraph, holder: Holder, rowProps: Partial<SceneNode> = {}) {
  const row = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 64,
    height: 64,
    layoutMode: 'HORIZONTAL',
    ...rowProps
  })
  const frame = graph.createNode('FRAME', row.id, {
    width: 64,
    height: 64,
    layoutGrow: 1,
    layoutAlignSelf: 'STRETCH'
  })
  const group = graph.createNode(holder, frame.id, {
    width: 64,
    height: 64,
    ...(holder === 'BOOLEAN_OPERATION' ? { booleanOperation: 'SUBTRACT' as const } : {})
  })
  const cover = graph.createNode('RECTANGLE', group.id, {
    width: 64,
    height: 64,
    horizontalConstraint: 'STRETCH',
    verticalConstraint: 'STRETCH'
  })
  const edge = graph.createNode('RECTANGLE', group.id, {
    x: 63,
    width: 1,
    height: 64,
    horizontalConstraint: 'MAX',
    verticalConstraint: 'STRETCH'
  })
  computeAllLayouts(graph)
  const read = () => ({ frame: boxOf(frame), cover: boxOf(cover), edge: boxOf(edge) })
  return { row, group, read }
}

function autoLayoutFrameWithAbsoluteGroup(
  graph: SceneGraph,
  parentId: string,
  sizing: Partial<SceneNode>
) {
  const frame = graph.createNode('FRAME', parentId, {
    width: 200,
    height: 100,
    layoutMode: 'HORIZONTAL',
    ...sizing
  })
  const group = graph.createNode('GROUP', frame.id, {
    width: 180,
    height: 80,
    layoutPositioning: 'ABSOLUTE'
  })
  const cover = graph.createNode('RECTANGLE', group.id, {
    width: 180,
    height: 80,
    horizontalConstraint: 'STRETCH',
    verticalConstraint: 'STRETCH'
  })
  const badge = graph.createNode('RECTANGLE', group.id, {
    x: 160,
    width: 20,
    height: 20,
    horizontalConstraint: 'MAX',
    verticalConstraint: 'MIN'
  })
  return { frame, read: () => [boxOf(group), boxOf(cover), boxOf(badge)] }
}

describe('layers in an absolute group of an auto layout frame', () => {
  const filledFrames: { name: string; sizing: Partial<SceneNode>; placed: number[][] }[] = [
    {
      name: 'a fixed frame',
      sizing: {},
      placed: [
        [0, 0, 280, 130],
        [0, 0, 280, 130],
        [260, 0, 20, 20]
      ]
    },
    {
      name: 'a frame that fills over its own Hug',
      sizing: { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' },
      placed: [
        [0, 0, 280, 130],
        [0, 0, 280, 130],
        [260, 0, 20, 20]
      ]
    },
    {
      name: 'a grid with a row that fills its height',
      sizing: {
        layoutMode: 'GRID',
        layoutGrow: 0,
        gridTemplateRows: [{ sizing: 'FR', value: 1 }]
      },
      placed: [
        [0, 0, 180, 130],
        [0, 0, 180, 130],
        [160, 0, 20, 20]
      ]
    }
  ]
  for (const { name, sizing, placed } of filledFrames) {
    test(`follow their constraints as a row fills ${name}`, () => {
      const graph = new SceneGraph()
      const row = graph.createNode('FRAME', graph.getPages()[0].id, {
        width: 200,
        height: 100,
        layoutMode: 'HORIZONTAL'
      })
      const { read } = autoLayoutFrameWithAbsoluteGroup(graph, row.id, {
        layoutGrow: 1,
        layoutAlignSelf: 'STRETCH',
        ...sizing
      })
      computeAllLayouts(graph)

      graph.updateNode(row.id, { width: 300, height: 150 })
      computeAllLayouts(graph)

      expect(read()).toEqual(placed)
    })
  }

  test('stay put as the content of a frame that fills over a saved Hug changes', () => {
    const graph = new SceneGraph()
    const row = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 200,
      height: 100,
      layoutMode: 'HORIZONTAL'
    })
    const { frame, read } = autoLayoutFrameWithAbsoluteGroup(graph, row.id, {
      layoutGrow: 1,
      layoutAlignSelf: 'STRETCH',
      primaryAxisSizing: 'HUG'
    })
    const second = autoLayoutFrameWithAbsoluteGroup(graph, graph.getPages()[0].id, {})
    graph.reparentNode(graph.getChildren(second.frame.id)[0].id, frame.id)
    const content = graph.createNode('RECTANGLE', frame.id, { width: 50, height: 20 })
    computeAllLayouts(graph)
    const start = [read(), second.read()]

    for (const width of [40, 10]) {
      graph.updateNode(content.id, { width })
      computeAllLayouts(graph)
      expect(frame.width).toBe(200)
      expect([read(), second.read()]).toEqual(start)
    }
  })

  test('in a frame that fills over its own Hug inside another such frame, stay put on every pass and follow the row', () => {
    const graph = new SceneGraph()
    const row = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 200,
      height: 100,
      layoutMode: 'HORIZONTAL'
    })
    const fillsOverHug: Partial<SceneNode> = {
      width: 200,
      height: 100,
      layoutMode: 'HORIZONTAL',
      layoutGrow: 1,
      layoutAlignSelf: 'STRETCH',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    }
    const outer = graph.createNode('FRAME', row.id, fillsOverHug)
    const { frame, read } = autoLayoutFrameWithAbsoluteGroup(graph, outer.id, fillsOverHug)
    graph.createNode('RECTANGLE', frame.id, { width: 50, height: 20 })
    computeAllLayouts(graph)
    const start = read()

    for (let pass = 0; pass < 3; pass++) {
      computeAllLayouts(graph)
      expect(read()).toEqual(start)
    }

    graph.updateNode(row.id, { width: 300 })
    computeAllLayouts(graph)
    expect(read()).toEqual([
      [0, 0, 280, 80],
      [0, 0, 280, 80],
      [260, 0, 20, 20]
    ])
  })

  test('stay where they are as a frame stretched across a Hug row hugs smaller', () => {
    const graph = new SceneGraph()
    const row = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 200,
      height: 100,
      layoutMode: 'HORIZONTAL',
      counterAxisSizing: 'HUG'
    })
    const frame = graph.createNode('FRAME', row.id, {
      width: 200,
      height: 100,
      layoutMode: 'HORIZONTAL',
      layoutAlignSelf: 'STRETCH',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    })
    const group = graph.createNode('GROUP', frame.id, {
      width: 180,
      height: 80,
      layoutPositioning: 'ABSOLUTE'
    })
    graph.createNode('RECTANGLE', group.id, { width: 180, height: 80 })
    const badge = graph.createNode('RECTANGLE', group.id, {
      y: 60,
      width: 20,
      height: 20,
      verticalConstraint: 'MAX'
    })
    const content = graph.createNode('RECTANGLE', frame.id, { width: 200, height: 100 })
    computeAllLayouts(graph)

    graph.updateNode(content.id, { height: 20 })
    for (let pass = 0; pass < 2; pass++) {
      computeAllLayouts(graph)
      expect([frame.height, badge.y]).toEqual([20, 60])
    }
  })

  test('reshape a vector network as they stretch', () => {
    const graph = new SceneGraph()
    const row = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 100,
      height: 100,
      layoutMode: 'HORIZONTAL'
    })
    const { frame } = autoLayoutFrameWithAbsoluteGroup(graph, row.id, {
      layoutGrow: 1,
      layoutAlignSelf: 'STRETCH'
    })
    const group = graph.getChildren(frame.id)[0]
    const corner = { x: 0, y: 0 }
    const line = graph.createNode('VECTOR', group.id, {
      width: 100,
      height: 100,
      horizontalConstraint: 'STRETCH',
      verticalConstraint: 'STRETCH',
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 100 }
        ],
        segments: [{ start: 0, end: 1, tangentStart: corner, tangentEnd: corner }],
        regions: []
      }
    })
    computeAllLayouts(graph)

    graph.updateNode(row.id, { width: 200, height: 200 })
    computeAllLayouts(graph)

    expect(line.vectorNetwork?.vertices).toEqual([
      { x: 0, y: 0 },
      { x: 200, y: 200 }
    ])
  })

  test('stay where they are as a Hug frame grows past them', () => {
    const graph = new SceneGraph()
    const { frame, read } = autoLayoutFrameWithAbsoluteGroup(graph, graph.getPages()[0].id, {
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    })
    const content = graph.createNode('RECTANGLE', frame.id, { width: 200, height: 100 })
    computeAllLayouts(graph)
    const start = read()

    graph.updateNode(content.id, { width: 300, height: 150 })
    computeAllLayouts(graph)

    expect([frame.width, frame.height]).toEqual([300, 150])
    expect(read()).toEqual(start)
  })

  test('stay where they are as a grid grows its auto rows around its content', () => {
    const graph = new SceneGraph()
    const { frame, read } = autoLayoutFrameWithAbsoluteGroup(graph, graph.getPages()[0].id, {
      layoutMode: 'GRID',
      height: 0
    })
    const start = read()
    graph.createNode('RECTANGLE', frame.id, { width: 20, height: 100 })

    computeAllLayouts(graph)

    expect(frame.height).toBe(100)
    expect(read()).toEqual(start)
  })

  test('follow the width a row fills but not the height the frame hugs', () => {
    const graph = new SceneGraph()
    const row = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 200,
      height: 300,
      layoutMode: 'HORIZONTAL'
    })
    const { frame, read } = autoLayoutFrameWithAbsoluteGroup(graph, row.id, {
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      layoutGrow: 1
    })
    const content = graph.createNode('RECTANGLE', frame.id, { width: 50, height: 100 })
    computeAllLayouts(graph)

    graph.updateNode(row.id, { width: 300 })
    computeAllLayouts(graph)
    const filled = [
      [0, 0, 280, 80],
      [0, 0, 280, 80],
      [260, 0, 20, 20]
    ]
    expect(read()).toEqual(filled)

    graph.updateNode(content.id, { height: 150 })
    computeAllLayouts(graph)
    expect([frame.width, frame.height]).toEqual([300, 150])
    expect(read()).toEqual(filled)
  })
})

describe('layers grouped in a frame that auto layout fills follow their constraints', () => {
  test('an auto layout frame in a group carries its pinned badge as it stretches', () => {
    const graph = new SceneGraph()
    const row = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 64,
      height: 64,
      layoutMode: 'HORIZONTAL'
    })
    const frame = graph.createNode('FRAME', row.id, {
      width: 64,
      height: 64,
      layoutGrow: 1,
      layoutAlignSelf: 'STRETCH'
    })
    const group = graph.createNode('GROUP', frame.id, { width: 64, height: 20 })
    const bar = graph.createNode('FRAME', group.id, {
      width: 64,
      height: 20,
      layoutMode: 'HORIZONTAL',
      horizontalConstraint: 'STRETCH'
    })
    const badge = graph.createNode('RECTANGLE', bar.id, {
      x: 54,
      width: 10,
      height: 10,
      layoutPositioning: 'ABSOLUTE',
      horizontalConstraint: 'MAX'
    })
    computeAllLayouts(graph)

    graph.updateNode(row.id, { width: 76 })
    computeAllLayouts(graph)

    expect([boxOf(bar), boxOf(badge)]).toEqual([
      [0, 0, 76, 20],
      [66, 0, 10, 10]
    ])
  })

  test('a Hug auto layout frame in a group keeps its badge and its group fits it', () => {
    const graph = new SceneGraph()
    const row = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 64,
      height: 64,
      layoutMode: 'HORIZONTAL'
    })
    const frame = graph.createNode('FRAME', row.id, {
      width: 64,
      height: 64,
      layoutGrow: 1,
      layoutAlignSelf: 'STRETCH'
    })
    const group = graph.createNode('GROUP', frame.id, { width: 64, height: 20 })
    const bar = graph.createNode('FRAME', group.id, {
      width: 64,
      height: 20,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      horizontalConstraint: 'STRETCH'
    })
    graph.createNode('RECTANGLE', bar.id, { width: 64, height: 20 })
    const badge = graph.createNode('RECTANGLE', bar.id, {
      x: 54,
      width: 10,
      height: 10,
      layoutPositioning: 'ABSOLUTE',
      horizontalConstraint: 'MAX'
    })
    computeAllLayouts(graph)
    const read = () => [[group.width, group.height], boxOf(bar), boxOf(badge)]
    const start = read()

    for (const width of [76, 64]) {
      graph.updateNode(row.id, { width })
      computeAllLayouts(graph)
      expect(read()).toEqual(start)
    }
  })

  for (const holder of ['GROUP', 'BOOLEAN_OPERATION'] as const) {
    test(`in a ${holder} as the row is resized`, () => {
      const graph = new SceneGraph()
      const { row, group, read } = filledFrame(graph, holder)

      graph.updateNode(row.id, { width: 76, height: 76 })
      computeAllLayouts(graph)

      expect(read()).toEqual(STRETCHED_TO_76)
      expect(boxOf(group)).toEqual([0, 0, 76, 76])
    })

    test(`in a ${holder} as a mode resizes the row, and undo puts them back`, () => {
      const graph = new SceneGraph()
      const sizes = graph.createCollection('Sizes')
      const large = graph.createMode(sizes.id, 'Large') ?? ''
      const side = graph.createVariable('Side', 'FLOAT', sizes.id, 64)
      side.valuesByMode[large] = 76
      const { row, read } = filledFrame(graph, holder, {
        boundVariables: { width: side.id, height: side.id }
      })
      reconcileVariableLayouts(graph, { variables: [side.id] })
      const editor = createEditor({ graph })
      editor.runLayoutForNode(row.id)
      const start = read()

      editor.updateNodeWithUndo(row.id, { variableModes: { [sizes.id]: large } }, 'Set mode')
      expect(read()).toEqual(STRETCHED_TO_76)

      editor.undo.undo()
      expect(read()).toEqual(start)
      editor.dispose()
    })
  }
})

test('several groups in one frame a row fills each follow their own constraints', () => {
  const graph = new SceneGraph()
  const row = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 64,
    height: 64,
    layoutMode: 'HORIZONTAL'
  })
  const frame = graph.createNode('FRAME', row.id, {
    width: 64,
    height: 64,
    layoutGrow: 1,
    layoutAlignSelf: 'STRETCH'
  })
  const holders: { holder: Holder; side: number }[] = [
    { holder: 'GROUP', side: 64 },
    { holder: 'BOOLEAN_OPERATION', side: 48 },
    { holder: 'GROUP', side: 32 }
  ]
  const placed = holders.map(({ holder, side }) => {
    const group = graph.createNode(holder, frame.id, {
      width: side,
      height: side,
      ...(holder === 'BOOLEAN_OPERATION' ? { booleanOperation: 'UNION' as const } : {})
    })
    const cover = graph.createNode('RECTANGLE', group.id, {
      width: side,
      height: side,
      horizontalConstraint: 'STRETCH',
      verticalConstraint: 'STRETCH'
    })
    const edge = graph.createNode('RECTANGLE', group.id, {
      x: side - 1,
      width: 1,
      height: side,
      horizontalConstraint: 'MAX',
      verticalConstraint: 'STRETCH'
    })
    return () => [boxOf(cover), boxOf(edge)]
  })
  const pinned = graph.createNode('RECTANGLE', frame.id, {
    x: 54,
    y: 54,
    width: 10,
    height: 10,
    horizontalConstraint: 'MAX',
    verticalConstraint: 'MAX'
  })
  computeAllLayouts(graph)

  graph.updateNode(row.id, { width: 76, height: 76 })
  computeAllLayouts(graph)

  expect(placed.map((read) => read())).toEqual([
    [
      [0, 0, 76, 76],
      [75, 0, 1, 76]
    ],
    [
      [0, 0, 60, 60],
      [59, 0, 1, 60]
    ],
    [
      [0, 0, 44, 44],
      [43, 0, 1, 44]
    ]
  ])
  expect(boxOf(pinned)).toEqual([66, 66, 10, 10])
})

test('a layout frame nested in a grouped layout frame places its pinned layer once', () => {
  const graph = new SceneGraph()
  const row = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 100,
    height: 100,
    layoutMode: 'HORIZONTAL'
  })
  const frame = graph.createNode('FRAME', row.id, {
    width: 100,
    height: 100,
    layoutGrow: 1,
    layoutAlignSelf: 'STRETCH'
  })
  const group = graph.createNode('GROUP', frame.id, { width: 100, height: 100 })
  const outer = graph.createNode('FRAME', group.id, {
    width: 100,
    height: 100,
    layoutMode: 'HORIZONTAL',
    horizontalConstraint: 'STRETCH',
    verticalConstraint: 'STRETCH'
  })
  const inner = graph.createNode('FRAME', outer.id, {
    width: 50,
    height: 50,
    layoutMode: 'HORIZONTAL',
    layoutPositioning: 'ABSOLUTE',
    horizontalConstraint: 'STRETCH',
    relativeHeight: { basis: 'VIEWPORT', percent: 50 }
  })
  const pinned = graph.createNode('RECTANGLE', inner.id, {
    x: 40,
    width: 10,
    height: 10,
    layoutPositioning: 'ABSOLUTE',
    horizontalConstraint: 'MAX'
  })
  computeAllLayouts(graph)

  graph.updateNode(row.id, { width: 200, height: 200 })
  computeAllLayouts(graph)

  expect([boxOf(outer), boxOf(inner), boxOf(pinned)]).toEqual([
    [0, 0, 200, 200],
    [0, 0, 150, 100],
    [140, 0, 10, 10]
  ])
})

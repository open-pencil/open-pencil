import { expect, test } from 'bun:test'

import { boxOf, expectClose } from '#core-tests/helpers/bound-size'

import { SceneGraph, type ConstraintType, type SceneNode } from '@open-pencil/scene-graph'

import { reconcileVariableLayouts } from '#core/layout/variables'

type Box = [x: number, y: number, width: number, height: number]
type BoundSides = Partial<Record<'width' | 'height', readonly number[]>>

interface Setup {
  frame: { width: readonly number[]; height: readonly number[] }
  size: readonly [width: number, height: number]
  constraints: readonly [ConstraintType, ConstraintType]
  bound: BoundSides
  transform?: Partial<Pick<SceneNode, 'rotation' | 'skew' | 'flipX' | 'flipY'>>
}

/** A layer at 10, 10 in a frame, both sized by variables with a value for each mode. */
function boundLayers({ frame, size: [width, height], constraints, bound, transform }: Setup) {
  const graph = new SceneGraph()
  const tokens = graph.createCollection('Sizes')
  const modes = [tokens.defaultModeId]
  while (modes.length < frame.width.length) {
    const mode = `mode-${modes.length}`
    graph.addMode(tokens.id, mode, mode)
    modes.push(mode)
  }
  const bind = (sides: BoundSides) =>
    Object.fromEntries(
      Object.entries(sides).map(([side, values]) => {
        const variable = graph.createVariable(side, 'FLOAT', tokens.id, values[0])
        modes.forEach((mode, at) => {
          variable.valuesByMode[mode] = values[at]
        })
        return [side, variable.id]
      })
    )
  const parent = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: frame.width[0],
    height: frame.height[0],
    boundVariables: bind(frame)
  })
  const boundVariables = bind(bound)
  const layer = (locksRatio: boolean) =>
    graph.createNode('RECTANGLE', parent.id, {
      x: 10,
      y: 10,
      width,
      height,
      horizontalConstraint: constraints[0],
      verticalConstraint: constraints[1],
      targetAspectRatio: locksRatio ? { x: width, y: height } : null,
      boundVariables,
      ...transform
    })
  const setMode = (at: number) => {
    graph.updateNode(parent.id, { variableModes: { [tokens.id]: modes[at] } })
    reconcileVariableLayouts(graph, { subtrees: [parent.id] })
  }
  return { locked: layer(true), free: layer(false), setMode }
}

const FIGMA_DIGITS = 1.9
const EXACT_DIGITS = 9

const START: Box = [10, 10, 30, 45]
const WIDTH = { width: [30, 34] }
const HEIGHT = { height: [45, 51] }
const BOTH = { ...WIDTH, ...HEIGHT }
const SAME_WIDTH = { width: [30, 30] }
const SAME_HEIGHT = { height: [45, 45] }

// Measured in Figma: a mode takes a frame from 100x100 to 130x110 and back. CENTER/SCALE comes back
// 0.05 off there too.
const figmaPlaces: [ConstraintType, ConstraintType, BoundSides, Box, Box, Box?][] = [
  ['CENTER', 'SCALE', WIDTH, [23.5, 11, 34, 51], [25, 11, 34, 49.5], [10.05, 10, 30, 45]],
  ['SCALE', 'SCALE', WIDTH, [13, 11, 34, 51], [13, 11, 34, 49.5]],
  ['STRETCH', 'MIN', WIDTH, [10, 10, 34, 51], [10, 10, 34, 45]],
  ['STRETCH', 'CENTER', WIDTH, [10, -7.5, 34, 51], [10, 15, 34, 45]],
  ['STRETCH', 'MAX', WIDTH, [10, -25, 34, 51], [10, 20, 34, 45]],
  ['STRETCH', 'STRETCH', WIDTH, [10, 10, 34, 51], [10, 10, 34, 55]],
  ['CENTER', 'STRETCH', WIDTH, [21.67, 10, 34, 51], [25, 10, 34, 55]],
  ['MAX', 'STRETCH', WIDTH, [33.33, 10, 34, 51], [40, 10, 34, 55]],
  ['STRETCH', 'MAX', BOTH, [10, -25, 34, 51], [10, 20, 34, 51]],
  ['MAX', 'STRETCH', BOTH, [33.33, 10, 34, 51], [40, 10, 34, 51]],
  ['MAX', 'STRETCH', SAME_WIDTH, [33.33, 10, 30, 45], [40, 10, 30, 55]],
  ['MAX', 'STRETCH', SAME_HEIGHT, [33.33, 10, 30, 45], [40, 10, 30, 45]],
  ['MIN', 'SCALE', SAME_WIDTH, [10, 11, 30, 45], [10, 11, 30, 49.5]]
]

for (const [horizontal, vertical, bound, locked, free, lockedBack = START] of figmaPlaces) {
  const values = Object.entries(bound).map(([side, [from, to]]) => `${side} ${from} to ${to}`)

  test(`a layer under ${horizontal}/${vertical} with ${values.join(', ')} is placed as in Figma`, () => {
    const layers = boundLayers({
      frame: { width: [100, 130], height: [100, 110] },
      size: [30, 45],
      constraints: [horizontal, vertical],
      bound
    })

    layers.setMode(1)
    expectClose(boxOf(layers.locked), locked, FIGMA_DIGITS)
    expectClose(boxOf(layers.free), free, FIGMA_DIGITS)

    layers.setMode(0)
    expectClose(boxOf(layers.locked), lockedBack, FIGMA_DIGITS)
    expectClose(boxOf(layers.free), START, FIGMA_DIGITS)
  })
}

// Figma places these elsewhere, but moving them as it moves an upright layer took some further off.
test.each<[string, Setup['transform']]>([
  ['turned by 30', { rotation: 30 }],
  ['turned by 90', { rotation: 90 }],
  ['turned by 180', { rotation: 180 }],
  ['skewed', { skew: 10 }],
  ['mirrored across', { flipX: true }],
  ['mirrored down', { flipY: true }]
])('a locked layer %s is not moved by its ratio', (_, transform) => {
  const { locked, setMode } = boundLayers({
    frame: { width: [100, 130], height: [100, 110] },
    size: [30, 45],
    constraints: ['STRETCH', 'MAX'],
    bound: WIDTH,
    transform
  })

  setMode(1)
  expectClose(boxOf(locked), [10, 20, 34, 51], EXACT_DIGITS)
  expect(locked).toMatchObject({ ...transform })

  setMode(0)
  expectClose(boxOf(locked), START, EXACT_DIGITS)
  expect(locked).toMatchObject({ ...transform })
})

test.each<[string, BoundSides, number]>([
  ['one side resized', { width: [40, 40.002], height: [20, 20.0009] }, 23],
  ['neither side resized', { width: [40, 40.0009], height: [20, 19.9991] }, 25]
])('bindings a hair off the size keep the ratio by their own values, %s', (_, bound, x) => {
  const { locked, setMode } = boundLayers({
    frame: { width: [100, 130], height: [100, 110] },
    size: [40, 20],
    constraints: ['CENTER', 'SCALE'],
    bound
  })

  setMode(1)
  expectClose(boxOf(locked), [x, 11, 40, 20], FIGMA_DIGITS)
})

const comesBack: [string, Setup, places: [x: number, y: number][]][] = [
  [
    'whose stretch passes zero on the way back',
    {
      frame: { width: [100, 130], height: [100, 110] },
      size: [20, 40],
      constraints: ['STRETCH', 'MAX'],
      bound: { width: [20, 16] }
    },
    [
      [10, 10],
      [10, -40]
    ]
  ],
  [
    'whose stretch passes zero on the way there',
    {
      frame: { width: [100, 80], height: [100, 90] },
      size: [15, 30],
      constraints: ['STRETCH', 'MAX'],
      bound: { width: [15, 12] }
    },
    [
      [10, 10],
      [10, 40]
    ]
  ],
  [
    'whose height stretches past zero on the way back',
    {
      frame: { width: [100, 110], height: [100, 130] },
      size: [40, 20],
      constraints: ['MAX', 'STRETCH'],
      bound: { height: [20, 16] }
    },
    [
      [10, 10],
      [-40, 10]
    ]
  ],
  [
    'whose sides pass zero one each way',
    {
      frame: { width: [100, 130], height: [100, 60] },
      size: [15, 30],
      constraints: ['STRETCH', 'STRETCH'],
      bound: { width: [15, 12] }
    },
    [
      [10, 10],
      [10, 10]
    ]
  ],
  [
    'whose stretch lands on zero',
    {
      frame: { width: [100, 80], height: [100, 90] },
      size: [20, 40],
      constraints: ['STRETCH', 'MAX'],
      bound: { width: [20, 16] }
    },
    [
      [10, 10],
      [10, 40]
    ]
  ],
  [
    'whose stretch passes zero between two of three modes',
    {
      frame: { width: [100, 130, 160], height: [100, 100, 100] },
      size: [20, 40],
      constraints: ['STRETCH', 'MAX'],
      bound: { width: [20, 40, 40] }
    },
    [
      [10, 10],
      [10, -50],
      [10, -110]
    ]
  ],
  [
    'whose value is the same in two of three modes',
    {
      frame: { width: [100, 110, 120], height: [100, 100, 100] },
      size: [30, 45],
      constraints: ['STRETCH', 'MAX'],
      bound: { width: [30, 30, 34] }
    },
    [
      [10, 10],
      [10, -5],
      [10, -20]
    ]
  ],
  [
    'whose bindings break the ratio in one of three modes',
    {
      frame: { width: [100, 110, 120], height: [100, 100, 100] },
      size: [30, 45],
      constraints: ['STRETCH', 'MAX'],
      bound: { width: [30, 32, 34], height: [45, 48, 60] }
    },
    [
      [10, 10],
      [10, -5],
      [10, -20]
    ]
  ]
]

test.each(comesBack)('a locked layer %s has one place in each mode', (_, setup, places) => {
  const { locked, setMode } = boundLayers(setup)
  const visits = [1, 2, 0, 2, 1, 0, 1, 0, 1].filter((mode) => mode < places.length)

  for (const mode of visits) {
    setMode(mode)

    const { width = [], height = [] } = setup.bound
    const ratio = setup.size[0] / setup.size[1]
    const size = [width[mode] ?? height[mode] * ratio, height[mode] ?? width[mode] / ratio]
    expectClose(boxOf(locked), [...places[mode], ...size], EXACT_DIGITS)
    expect([locked.flipX, locked.flipY]).toEqual([false, false])
  }
})

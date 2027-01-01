import type { SceneGraph } from '@open-pencil/scene-graph'
import { solid } from '@open-pencil/test-support/paints'

import { linearGradient } from '../paints'

const STROKE_VARIANTS = [
  { align: 'INSIDE', cornerRadius: 0 },
  { align: 'CENTER', cornerRadius: 0 },
  { align: 'OUTSIDE', cornerRadius: 0 },
  { align: 'OUTSIDE', cornerRadius: 24 }
] as const

export function createBooleanStrokeAlignmentScene(graph: SceneGraph, pageId: string): void {
  for (const [index, { align, cornerRadius }] of STROKE_VARIANTS.entries()) {
    const group = graph.createNode('BOOLEAN_OPERATION', pageId, {
      name: `${align} ${cornerRadius} boolean`,
      x: 72 + index * 152,
      y: 92,
      width: 124,
      height: 104,
      booleanOperation: 'UNION',
      cornerRadius,
      fills: [solid(0.23, 0.51, 0.96)],
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0.96, g: 0.35, b: 0.35, a: 1 },
          weight: 10,
          visible: true,
          opacity: 0.6,
          align
        }
      ]
    })
    graph.createNode('RECTANGLE', group.id, {
      name: `${align} rectangle`,
      x: 0,
      y: 18,
      width: 82,
      height: 70
    })
    graph.createNode('RECTANGLE', group.id, {
      name: `${align} square`,
      x: 42,
      y: 0,
      width: 82,
      height: 104
    })
  }
}

const FILL_BLEND_MODES = ['NORMAL', 'OVERLAY', 'MULTIPLY', 'SCREEN'] as const

const GREY_RAMP = [
  { r: 0.2, g: 0.2, b: 0.2, a: 1 },
  { r: 0.9, g: 0.9, b: 0.9, a: 1 }
]

export function createBooleanFillBlendScene(graph: SceneGraph, pageId: string): void {
  for (const [index, blendMode] of FILL_BLEND_MODES.entries()) {
    const fills = [solid(0.9, 0.1, 0.1), { ...linearGradient(GREY_RAMP), opacity: 0.5, blendMode }]
    const x = 72 + index * 152
    graph.createNode('ELLIPSE', pageId, {
      name: `${blendMode} ellipse`,
      x,
      y: 32,
      width: 112,
      height: 112,
      fills
    })
    const ring = graph.createNode('BOOLEAN_OPERATION', pageId, {
      name: `${blendMode} ring`,
      x,
      y: 168,
      width: 112,
      height: 112,
      booleanOperation: 'SUBTRACT',
      fills
    })
    graph.createNode('ELLIPSE', ring.id, { name: `${blendMode} outer`, width: 112, height: 112 })
    graph.createNode('ELLIPSE', ring.id, {
      name: `${blendMode} hole`,
      x: 32,
      y: 32,
      width: 48,
      height: 48
    })
  }
}

const RING_RED = solid(0.9, 0.2, 0.2)

export function createBooleanImageOperandScene(graph: SceneGraph, pageId: string): void {
  const ring = graph.createNode('BOOLEAN_OPERATION', pageId, {
    name: 'Image operand ring',
    x: 120,
    y: 80,
    width: 160,
    height: 160,
    booleanOperation: 'SUBTRACT',
    fills: [RING_RED]
  })
  graph.createNode('ELLIPSE', ring.id, {
    name: 'Image outer',
    width: 160,
    height: 160,
    fills: [
      RING_RED,
      {
        type: 'IMAGE',
        imageHash: 'missing',
        imageScaleMode: 'FILL',
        color: { r: 0, g: 0, b: 0, a: 0 },
        visible: true,
        opacity: 1
      }
    ]
  })
  graph.createNode('ELLIPSE', ring.id, {
    name: 'Inner',
    x: 20,
    y: 20,
    width: 120,
    height: 120,
    fills: [RING_RED]
  })
}

const SUNSET = [
  { r: 0.96, g: 0.62, b: 0.04, a: 1 },
  { r: 0.86, g: 0.15, b: 0.47, a: 1 },
  { r: 0.31, g: 0.27, b: 0.9, a: 1 }
]

/**
 * A subtraction whose box is its result: a 160 by 120 base with its right half cut away by a
 * cutter of the same size, under a left to right gradient. Returns the cutter, whose corner radius
 * a spec rounds to widen the result, and with it the box the gradient spans.
 */
export function createBooleanGradientRefitScene(graph: SceneGraph, pageId: string): string {
  const cut = graph.createNode('BOOLEAN_OPERATION', pageId, {
    name: 'Gradient cut',
    x: 120,
    y: 80,
    width: 80,
    height: 120,
    booleanOperation: 'SUBTRACT',
    fills: [linearGradient(SUNSET)]
  })
  graph.createNode('RECTANGLE', cut.id, { name: 'Base', width: 160, height: 120 })
  return graph.createNode('RECTANGLE', cut.id, {
    name: 'Cutter',
    x: 80,
    width: 160,
    height: 120
  }).id
}

export function createBooleanFilledFrameRefitScene(graph: SceneGraph, pageId: string): string {
  const row = graph.createNode('FRAME', pageId, {
    name: 'Row',
    x: 20,
    y: 40,
    width: 160,
    height: 120,
    layoutMode: 'HORIZONTAL'
  })
  const filled = graph.createNode('FRAME', row.id, {
    name: 'Filled frame',
    width: 160,
    height: 120,
    layoutGrow: 1,
    layoutAlignSelf: 'STRETCH'
  })
  const border = graph.createNode('BOOLEAN_OPERATION', filled.id, {
    name: 'Border',
    width: 160,
    height: 120,
    booleanOperation: 'SUBTRACT',
    fills: [solid(0.23, 0.51, 0.96)]
  })
  graph.createNode('RECTANGLE', border.id, {
    name: 'Outer',
    width: 160,
    height: 120,
    horizontalConstraint: 'STRETCH',
    verticalConstraint: 'STRETCH'
  })
  graph.createNode('RECTANGLE', border.id, {
    name: 'Inner',
    x: 16,
    y: 16,
    width: 128,
    height: 88,
    horizontalConstraint: 'STRETCH',
    verticalConstraint: 'STRETCH'
  })
  return row.id
}

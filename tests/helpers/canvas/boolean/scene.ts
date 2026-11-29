import type { SceneGraph } from '@open-pencil/scene-graph'

import { solid } from '../paints'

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

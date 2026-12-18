import type { VectorNetwork } from '@open-pencil/scene-graph'

const zero = { x: 0, y: 0 }
export const straightSegment = (start: number, end: number) => ({
  start,
  end,
  tangentStart: zero,
  tangentEnd: zero
})

/** A triangle whose right edge a segment from its left tip splits into two regions. */
export const splitTriangle: VectorNetwork = {
  vertices: [
    { x: 0, y: 30 },
    { x: 100, y: 0 },
    { x: 100, y: 60 },
    { x: 100, y: 30 }
  ],
  segments: [
    straightSegment(0, 1),
    straightSegment(1, 3),
    straightSegment(3, 2),
    straightSegment(2, 0),
    straightSegment(0, 3)
  ],
  regions: [
    { windingRule: 'NONZERO', loops: [[0, 1, 4]] },
    { windingRule: 'NONZERO', loops: [[4, 2, 3]] }
  ]
}

/** The same triangle as one region whose loop turns at the split edge's junction. */
export const triangleAroundASplitEdge: VectorNetwork = {
  ...splitTriangle,
  regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] }]
}

/** One curve from its vertex back to it, a teardrop pointing left. */
export const teardrop: VectorNetwork = {
  vertices: [{ x: 0, y: 50 }],
  segments: [{ start: 0, end: 0, tangentStart: { x: 100, y: -40 }, tangentEnd: { x: 100, y: 40 } }],
  regions: [{ windingRule: 'NONZERO', loops: [[0]] }]
}

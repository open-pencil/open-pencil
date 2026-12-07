import { describe, expect, test } from 'bun:test'

import { strokeOverflow } from '@open-pencil/scene-graph/geometry'

describe('strokeOverflow at mitered corners', () => {
  const stroke = {
    type: 'SOLID' as const,
    color: { r: 0, g: 0, b: 0, a: 1 },
    weight: 10,
    opacity: 1,
    visible: true,
    align: 'CENTER' as const
  }
  const zero = { x: 0, y: 0 }
  /** An open chevron whose apex is a 40° corner. */
  const half = Math.tan((20 * Math.PI) / 180) * 100
  const chevron = {
    vertices: [
      { x: -half, y: 100 },
      { x: 0, y: 0 },
      { x: half, y: 100 }
    ],
    segments: [
      { start: 0, end: 1, tangentStart: zero, tangentEnd: zero },
      { start: 1, end: 2, tangentStart: zero, tangentEnd: zero }
    ],
    regions: []
  }

  test('reaches the miter tip, as Figma’s render bounds do', () => {
    // Half the weight over sin(20°): 14.6.
    expect(strokeOverflow([stroke], 'NONE', chevron, { strokeJoin: 'MITER' })).toBeCloseTo(
      5 / Math.sin((20 * Math.PI) / 180),
      6
    )
  })

  test('stays at half the weight for round joins and past the miter limit', () => {
    expect(strokeOverflow([stroke], 'NONE', chevron, { strokeJoin: 'ROUND' })).toBe(5)
    expect(
      strokeOverflow([stroke], 'NONE', chevron, { strokeJoin: 'MITER', strokeMiterLimit: 2 })
    ).toBe(5)
  })

  test('reaches a miter where a vector’s regions meet at a junction', () => {
    // Two regions split triangle ABC along A→(100, 30); region strokes join AB and AC around A.
    const network = {
      vertices: [
        { x: 0, y: 30 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
        { x: 100, y: 30 }
      ],
      segments: [
        { start: 0, end: 1, tangentStart: zero, tangentEnd: zero },
        { start: 1, end: 3, tangentStart: zero, tangentEnd: zero },
        { start: 3, end: 2, tangentStart: zero, tangentEnd: zero },
        { start: 2, end: 0, tangentStart: zero, tangentEnd: zero },
        { start: 0, end: 3, tangentStart: zero, tangentEnd: zero }
      ],
      regions: [
        { windingRule: 'NONZERO' as const, loops: [[0, 1, 4]] },
        { windingRule: 'NONZERO' as const, loops: [[4, 2, 3]] }
      ]
    }
    const outside = { ...stroke, weight: 20, align: 'OUTSIDE' as const }
    // The full weight over sin(θ/2), θ the 33.4° corner at A.
    expect(strokeOverflow([outside], 'NONE', network, { strokeJoin: 'MITER' })).toBeCloseTo(
      20 / Math.sin(Math.atan(0.3)),
      6
    )
  })
})

describe('strokeOverflow at a junction of regions', () => {
  const zero = { x: 0, y: 0 }
  const line = (start: number, end: number) => ({
    start,
    end,
    tangentStart: zero,
    tangentEnd: zero
  })
  const vertices = [
    { x: 0, y: 30 },
    { x: 100, y: 0 },
    { x: 100, y: 60 },
    { x: 100, y: 30 }
  ]
  const segments = [line(0, 1), line(1, 3), line(3, 2), line(2, 0), line(0, 3)]
  const outside = {
    type: 'SOLID' as const,
    color: { r: 0, g: 0, b: 0, a: 1 },
    weight: 20,
    opacity: 1,
    visible: true,
    align: 'OUTSIDE' as const
  }
  const miterAtTheTip = 20 / Math.sin(Math.atan(30 / 100))

  test('reaches the miter of a single region whose loop turns at the junction', () => {
    const oneRegion = {
      vertices,
      segments,
      regions: [{ windingRule: 'NONZERO' as const, loops: [[0, 1, 2, 3]] }]
    }
    expect(
      strokeOverflow([outside], 'NONE', oneRegion, { strokeJoin: 'MITER', strokeMiterLimit: 4 })
    ).toBeCloseTo(miterAtTheTip, 6)
  })

  test('reaches only the corners inside the runs an unfilled centred vector strokes', () => {
    const oneRegion = {
      vertices,
      segments,
      regions: [{ windingRule: 'NONZERO' as const, loops: [[0, 1, 2, 3]] }]
    }
    const centred = { ...outside, align: 'CENTER' as const }
    const shape = { type: 'VECTOR', strokeJoin: 'MITER' as const, strokeMiterLimit: 4 }
    const miterAtTheTopCorner = 10 / Math.sin(Math.atan(100 / 30) / 2)
    expect(strokeOverflow([centred], 'NONE', oneRegion, { ...shape, fills: [] })).toBeCloseTo(
      miterAtTheTopCorner,
      6
    )
    expect(
      strokeOverflow([centred], 'NONE', oneRegion, { ...shape, fills: [{ visible: true }] })
    ).toBeCloseTo(miterAtTheTip / 2, 6)
  })

  test('stays at half the weight where open lines meet, as their runs take caps there', () => {
    const openY = {
      vertices: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 20 },
        { x: -50, y: -50 }
      ],
      segments: [line(0, 1), line(0, 2), line(0, 3)],
      regions: []
    }
    const centred = { ...outside, align: 'CENTER' as const }
    expect(
      strokeOverflow([centred], 'NONE', openY, { strokeJoin: 'MITER', strokeMiterLimit: 4 })
    ).toBe(10)
  })
})

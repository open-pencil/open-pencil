import { describe, expect, test } from 'bun:test'

import type { Fill, Stroke, VectorNetwork } from '@open-pencil/scene-graph'
import { moveBlob } from '@open-pencil/test-support/geometry'
import { straightSegment } from '@open-pencil/test-support/junction-networks'

import { BLACK_STROKE, loopsNetwork, paths, rects, solid, square, svgOf } from './helpers'

describe('a stroke over fills SVG cannot all draw', () => {
  const stroke = BLACK_STROKE
  // Noise has no SVG paint, so it is left out; the stroke goes on the fill drawn last.
  const noise: Fill = {
    type: 'NOISE',
    color: { r: 1, g: 1, b: 1, a: 1 },
    opacity: 1,
    visible: true
  }

  test('goes on the last fill a shape draws', () => {
    const svg = svgOf((graph, pageId) => [
      graph.createNode('RECTANGLE', pageId, {
        width: 10,
        height: 10,
        fills: [solid(1, 0, 0, 1, 1), solid(0, 0, 1, 1, 1), noise],
        strokes: [stroke]
      }).id
    ])
    expect(rects(svg)).toHaveLength(2)
    expect(rects(svg)[0]).not.toContain('stroke=')
    expect(rects(svg)[1]).toContain('fill="#0000FF"')
    expect(rects(svg)[1]).toContain('stroke="#000000"')
  })

  test('draws alone on a shape with no fill SVG draws', () => {
    const svg = svgOf((graph, pageId) => [
      graph.createNode('RECTANGLE', pageId, {
        width: 10,
        height: 10,
        fills: [noise, noise],
        strokes: [stroke]
      }).id
    ])
    expect(rects(svg)).toHaveLength(1)
    expect(rects(svg)[0]).toContain('stroke="#000000"')
  })

  test('goes on the last paint a vector region draws', () => {
    const svg = svgOf((graph, pageId) => [
      graph.createNode('VECTOR', pageId, {
        width: 10,
        height: 10,
        strokes: [stroke],
        vectorNetwork: {
          vertices: [],
          segments: [],
          regions: [{ windingRule: 'NONZERO', loops: [], fills: [solid(0, 0, 1, 1, 1), noise] }]
        },
        fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: moveBlob(0, 0) }]
      }).id
    ])
    expect(paths(svg)).toEqual([
      '<path d="M0 0" fill="#0000FF" stroke="#000000" stroke-width="2"/>'
    ])
  })
})

describe('a vector with several filled regions exported to SVG', () => {
  const stroke = BLACK_STROKE

  // The canvas strokes after every fill, so a later region's fill cannot cover an earlier stroke.
  test('draws the strokes after every region fill', () => {
    const svg = svgOf((graph, pageId) => [
      graph.createNode('VECTOR', pageId, {
        width: 10,
        height: 10,
        strokes: [stroke],
        vectorNetwork: {
          vertices: [],
          segments: [],
          regions: [
            { windingRule: 'NONZERO', loops: [], fills: [solid(1, 0, 0, 1, 1)] },
            { windingRule: 'NONZERO', loops: [], fills: [solid(0, 0, 1, 1, 1)] }
          ]
        },
        fillGeometry: [
          { windingRule: 'NONZERO', commandsBlob: moveBlob(0, 0) },
          { windingRule: 'NONZERO', commandsBlob: moveBlob(10, 0) }
        ]
      }).id
    ])
    expect(paths(svg)).toEqual([
      '<path d="M0 0" fill="#FF0000" stroke="none" stroke-width="2"/>',
      '<path d="M10 0" fill="#0000FF" stroke="none" stroke-width="2"/>',
      '<path d="M0 0" fill="none" stroke="#000000" stroke-width="2"/>',
      '<path d="M10 0" fill="none" stroke="#000000" stroke-width="2"/>'
    ])
  })
})

describe('a zero-weight stroke', () => {
  test('is left out, as Figma leaves it out, since it draws nothing', () => {
    const svg = svgOf((graph, pageId) => [
      graph.createNode('RECTANGLE', pageId, {
        width: 10,
        height: 10,
        fills: [solid(0, 0, 1, 1, 1)],
        strokes: [{ ...BLACK_STROKE, weight: 0 }]
      }).id
    ])
    expect(rects(svg)).toEqual(['<rect width="10" height="10" fill="#0000FF"/>'])
  })
})

describe("a vector's saved stroke", () => {
  const saved = (align: Stroke['align'], under: Stroke[] = []) =>
    svgOf((graph, pageId) => [
      graph.createNode('VECTOR', pageId, {
        width: 10,
        height: 10,
        strokes: [...under, { ...BLACK_STROKE, align }],
        fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: moveBlob(3, 4) }],
        strokeGeometry: [{ windingRule: 'NONZERO', commandsBlob: moveBlob(5, 6) }]
      }).id
    ])

  test('is cut to the shape when inside it', () => {
    const svg = saved('INSIDE')
    expect(svg).toMatch(/<clipPath id="clip\d+">\s*<path d="M3 4"\/>\s*<\/clipPath>/)
    expect(paths(svg).at(-1)).toMatch(/d="M5 6".* clip-path="url\(#clip\d+\)"/)
  })

  test('has the shape cut out when outside it', () => {
    const svg = saved('OUTSIDE')
    expect(svg).toMatch(/<mask [^>]*>\s*<rect [^>]*fill="#fff"\/>\s*<path d="M3 4" fill="#000"\/>/)
    expect(paths(svg).at(-1)).toMatch(/d="M5 6".* mask="url\(#mask\d+\)"/)
  })

  test('follows the stroke it draws, not one that draws nothing', () => {
    const nothing: Stroke = { ...BLACK_STROKE, align: 'OUTSIDE', weight: 0 }
    expect(saved('CENTER', [nothing])).toBe(saved('CENTER'))
  })

  test('is drawn whole when centered', () => {
    expect(paths(saved('CENTER')).at(-1)).toBe('<path d="M5 6" fill="#000000" stroke="none"/>')
  })
})

describe("a stroke beside a vector's regions", () => {
  const straight = (ends: [start: number, end: number][]) =>
    ends.map(([start, end]) => straightSegment(start, end))
  const stroked = (stroke: Partial<Stroke>, vectorNetwork: VectorNetwork) =>
    svgOf((graph, pageId) => [
      graph.createNode('VECTOR', pageId, {
        width: 40,
        height: 20,
        strokes: [{ ...BLACK_STROKE, ...stroke }],
        vectorNetwork
      }).id
    ])
  const one: VectorNetwork = {
    ...loopsNetwork([square(0, 0, 20)]),
    regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] }]
  }
  const outline = 'M0 0L20 0L20 20L0 20L0 0Z'

  test('is drawn at twice its weight and cut to them when inside', () => {
    const svg = stroked({ align: 'INSIDE' }, one)
    expect(svg).toMatch(
      new RegExp(`<clipPath id="clip\\d+">\\s*<path d="${outline}"/>\\s*</clipPath>`)
    )
    expect(paths(svg).at(-1)).toMatch(
      new RegExp(`d="${outline}" .*stroke-width="4" clip-path="url\\(#clip\\d+\\)"`)
    )
  })

  test('is drawn at twice its weight with them cut out when outside', () => {
    const svg = stroked({ align: 'OUTSIDE' }, one)
    expect(svg).toMatch(
      new RegExp(`<mask [^>]*>\\s*<rect [^>]*/>\\s*<path d="${outline}" fill="#000"/>`)
    )
    expect(paths(svg).at(-1)).toMatch(
      new RegExp(`d="${outline}" .*stroke-width="4" mask="url\\(#mask\\d+\\)"`)
    )
  })

  test('is masked around the path when it lies outside the layer box', () => {
    const moved = { ...one, vertices: square(100, 0, 20) }
    const mask = stroked({ align: 'OUTSIDE' }, moved).match(
      /<mask [^>]* x="(-?\d+)"[^>]* width="(\d+)"/
    )
    const [x, width] = [Number(mask?.[1]), Number(mask?.[2])]
    expect(x).toBeLessThanOrEqual(98)
    expect(x + width).toBeGreaterThanOrEqual(122)
  })

  const adjacent: VectorNetwork = {
    vertices: [...square(0, 0, 20), { x: 40, y: 0 }, { x: 40, y: 20 }],
    segments: straight([
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [1, 4],
      [4, 5],
      [5, 2]
    ]),
    regions: [
      { windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] },
      { windingRule: 'NONZERO', loops: [[4, 5, 6, 1]] }
    ]
  }

  test('keeps its own weight on a border they share, as one translucent shape', () => {
    const svg = stroked({ align: 'INSIDE', opacity: 0.5 }, adjacent)
    expect(svg).toMatch(/<g opacity="0.5" clip-path="url\(#clip\d+\)">/)
    const line = 'fill="none" stroke="#000000"'
    expect(paths(svg).slice(-2)).toEqual([
      `<path d="M0 0L20 0L40 0L40 20L20 20L0 20L0 0ZM20 0L20 20" ${line} stroke-width="2"/>`,
      `<path d="M0 0L20 0L40 0L40 20L20 20L0 20L0 0Z" ${line} stroke-width="4"/>`
    ])
  })

  test('paints a gradient with transparent stops once where their borders overlap', () => {
    const svg = stroked(
      {
        align: 'INSIDE',
        type: 'GRADIENT_LINEAR',
        gradientStops: [
          { position: 0, color: { r: 1, g: 0, b: 0, a: 0.5 } },
          { position: 1, color: { r: 0, g: 0, b: 1, a: 0.5 } }
        ],
        gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
      },
      adjacent
    )
    expect(svg).toMatch(/<mask [^>]*>\s*(<path [^>]*stroke="#fff"[^>]*>\s*){2}<\/mask>/)
    expect(rects(svg)).toHaveLength(1)
    expect(rects(svg)[0]).toMatch(/fill="url\(#grad\d+\)" mask="url\(#mask\d+\)"/)
  })

  test('ends a border at a junction where a shared one goes on, as on the canvas', () => {
    // A square with a smaller one in its top left corner, sharing that corner's borders.
    const svg = stroked(
      { align: 'OUTSIDE' },
      {
        vertices: [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 40, y: 0 },
          { x: 40, y: 40 },
          { x: 0, y: 40 },
          { x: 0, y: 20 },
          { x: 20, y: 20 }
        ],
        segments: straight([
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 4],
          [4, 5],
          [5, 0],
          [1, 6],
          [6, 5]
        ]),
        regions: [
          { windingRule: 'NONZERO', loops: [[0, 1, 2, 3, 4, 5]] },
          { windingRule: 'NONZERO', loops: [[0, 6, 7, 5]] }
        ]
      }
    )
    expect(paths(svg).at(-1)).toContain('d="M20 0L40 0L40 40L0 40L0 20M20 0L20 20L0 20"')
  })

  test('stays centred when dashed, as on the canvas', () => {
    const svg = stroked({ align: 'INSIDE', dashPattern: [4, 2] }, one)
    expect(svg).not.toContain('clip-path')
    expect(paths(svg).at(-1)).toContain('stroke-width="2"')
  })
})

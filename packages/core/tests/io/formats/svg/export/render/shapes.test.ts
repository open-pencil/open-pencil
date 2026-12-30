import { describe, expect, test } from 'bun:test'

import type { Vector } from '@open-pencil/scene-graph/primitives'
import { straightNetwork } from '@open-pencil/scene-graph/vector-network'
import { expectDefined } from '@open-pencil/test-support/assert'
import { makeSceneGraph, firstPageId } from '@open-pencil/test-support/scene'

import { renderNodeSVGElement } from '#core/io/formats/svg/export'

import { exportSVG, exportSVGOrThrow, paths, renderNodesToSVGOrThrow, svgOf } from '../helpers'

describe('renderNodesToSVG()', () => {
  test('returns null for empty selection', () => {
    const graph = makeSceneGraph('Page 1')
    expect(exportSVG(graph, [])).toBeNull()
  })

  test('returns null for hidden nodes', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('RECTANGLE', firstPageId(graph), {
      width: 100,
      height: 50,
      visible: false
    })
    expect(exportSVG(graph, [node.id])).toBeNull()
  })

  test('basic rectangle', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('RECTANGLE', firstPageId(graph), {
      width: 100,
      height: 50,
      fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('<svg')
    expect(result).toContain('width="100"')
    expect(result).toContain('height="50"')
    expect(result).toContain('viewBox="0 0 100 50"')
    expect(result).toContain('<rect')
    expect(result).toContain('fill="#FF0000"')
  })

  test('xml declaration', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('RECTANGLE', firstPageId(graph), {
      width: 10,
      height: 10,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    const withDecl = renderNodesToSVGOrThrow(graph, firstPageId(graph), [node.id], {
      xmlDeclaration: true
    })
    const withoutDecl = renderNodesToSVGOrThrow(graph, firstPageId(graph), [node.id], {
      xmlDeclaration: false
    })
    expect(withDecl).toStartWith('<?xml')
    expect(withoutDecl).toStartWith('<svg')
  })

  test('ellipse', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('ELLIPSE', firstPageId(graph), {
      width: 80,
      height: 60,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0.5, b: 1, a: 1 }, opacity: 1, visible: true }]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('<ellipse')
    expect(result).toContain('cx="40"')
    expect(result).toContain('cy="30"')
    expect(result).toContain('rx="40"')
    expect(result).toContain('ry="30"')
  })

  test('line', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('LINE', firstPageId(graph), {
      width: 100,
      height: 0,
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          weight: 2,
          opacity: 1,
          visible: true,
          align: 'CENTER' as const
        }
      ]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('<line')
    expect(result).toContain('x2="100"')
    expect(result).toContain('stroke-width="2"')
  })

  test('star', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('STAR', firstPageId(graph), {
      width: 100,
      height: 100,
      pointCount: 5,
      starInnerRadius: 0.382,
      fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('<polygon')
    expect(result).toContain('points="')
  })

  test('polygon', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('POLYGON', firstPageId(graph), {
      width: 100,
      height: 100,
      pointCount: 6,
      fills: [{ type: 'SOLID', color: { r: 0, g: 1, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('<polygon')
  })

  test('rounded rectangle', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('RECTANGLE', firstPageId(graph), {
      width: 200,
      height: 100,
      cornerRadius: 16,
      fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('rx="16"')
    expect(result).toContain('ry="16"')
  })

  test('independent corners produce path', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('RECTANGLE', firstPageId(graph), {
      width: 100,
      height: 50,
      cornerRadius: 10,
      independentCorners: true,
      topLeftRadius: 10,
      topRightRadius: 0,
      bottomRightRadius: 20,
      bottomLeftRadius: 5,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('<path')
    expect(result).toContain('d="M10 0')
  })

  test('text node', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('TEXT', firstPageId(graph), {
      width: 200,
      height: 24,
      text: 'Hello World',
      fontSize: 18,
      fontWeight: 700,
      fontFamily: 'Inter',
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('<text')
    expect(result).toContain('font-size="18"')
    expect(result).toContain('font-weight="700"')
    expect(result).toContain('font-family="Inter"')
    expect(result).toContain('>Hello World</text>')
  })

  // An anchor's end is where right-to-left text ends reading: its left edge.
  test('rtl text node aligned left ends at the left edge', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('TEXT', firstPageId(graph), {
      width: 180,
      height: 24,
      text: 'مرحبا',
      fontSize: 18,
      textDirection: 'RTL',
      textAlignHorizontal: 'LEFT',
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('direction="rtl"')
    expect(result).toContain('text-anchor="end"')
    expect(result).toContain('x="0"')
  })

  test('text with style runs', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('TEXT', firstPageId(graph), {
      width: 200,
      height: 24,
      text: 'Hello Bold',
      fontSize: 14,
      fontFamily: 'Inter',
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
      styleRuns: [
        { start: 0, length: 6, style: {} },
        { start: 6, length: 4, style: { fontWeight: 700 } }
      ]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('<tspan')
    expect(result).toContain('font-weight="700"')
  })

  test('opacity', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('RECTANGLE', firstPageId(graph), {
      width: 50,
      height: 50,
      opacity: 0.5,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('opacity="0.5"')
  })

  test('rotation', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('RECTANGLE', firstPageId(graph), {
      width: 100,
      height: 50,
      rotation: 45,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('rotate(45,')
  })

  test('a skew keeps the y axis at its length', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('RECTANGLE', firstPageId(graph), {
      width: 100,
      height: 60,
      skew: 30,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('matrix(1 0 0.5 0.866025 -15 4.02)')
  })

  test('stroke with dash pattern', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('RECTANGLE', firstPageId(graph), {
      width: 100,
      height: 100,
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          weight: 2,
          opacity: 1,
          visible: true,
          align: 'CENTER' as const,
          dashPattern: [5, 3]
        }
      ]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('stroke-dasharray="5 3"')
  })

  // Figma writes this path's dashes as pieces: [18, 12] fitted to the 100 px side and then the
  // 70 px one, with half a dash at either end, and the two dashes meeting at the corner as one.
  test('dashed open path writes each dash fitted to its segment, as Figma does', () => {
    const graph = makeSceneGraph('Page 1')
    const still = { x: 0, y: 0 }
    const node = graph.createNode('VECTOR', firstPageId(graph), {
      width: 100,
      height: 70,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 70 }
        ],
        segments: [
          { start: 0, end: 1, tangentStart: still, tangentEnd: still },
          { start: 1, end: 2, tangentStart: still, tangentEnd: still }
        ],
        regions: []
      },
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          weight: 4,
          opacity: 1,
          visible: true,
          align: 'CENTER' as const,
          dashPattern: [18, 12]
        }
      ]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).not.toContain('stroke-dasharray')
    expect(result).toContain(
      'd="M0 0L10 0M23.33 0L43.33 0M56.67 0L76.67 0M90 0L100 0L100 10.5M100 24.5L100 45.5M100 59.5L100 70"'
    )
  })

  /** The path data of an exported vector through `vertices`, stroked with `dashPattern`. */
  function dashedData(
    vertices: Vector[],
    segments: Array<{ start: number; end: number; tangentEnd?: Vector }>,
    dashPattern: number[]
  ) {
    const graph = makeSceneGraph('Page 1')
    const still = { x: 0, y: 0 }
    const node = graph.createNode('VECTOR', firstPageId(graph), {
      width: vertices.reduce((most, vertex) => Math.max(most, vertex.x), 0),
      height: vertices.reduce((most, vertex) => Math.max(most, vertex.y), 0),
      vectorNetwork: {
        vertices,
        segments: segments.map(({ start, end, tangentEnd = still }) => ({
          start,
          end,
          tangentStart: still,
          tangentEnd
        })),
        regions: []
      },
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          weight: 4,
          opacity: 1,
          visible: true,
          align: 'CENTER' as const,
          dashPattern
        }
      ]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    return expectDefined(/ d="([^"]*)"/.exec(result), 'path data')[1]
  }

  const line = [
    { x: 0, y: 0 },
    { x: 100, y: 0 }
  ]

  // Figma's export of a 100 px path: [0, 10] dashes as [10], and [5, 0, 3, 7] as [5, 3, 7], whose
  // odd cycle is fitted once, seven times along, starting with half a dash and ending in a gap.
  test('a dashed path drops lengths of zero and fits an odd cycle once, as Figma does', () => {
    const tens = 'M0 0L5 0M15 0L25 0M35 0L45 0M55 0L65 0M75 0L85 0M95 0L100 0'
    expect(dashedData(line, [{ start: 0, end: 1 }], [0, 10])).toBe(tens)
    expect(dashedData(line, [{ start: 0, end: 1 }], [10, 0])).toBe(tens)
    expect(dashedData(line, [{ start: 0, end: 1 }], [5, 0, 3, 7])).toBe(
      'M0 0L2.38 0M5.24 0L11.9 0M16.67 0L19.52 0M26.19 0L30.95 0M33.81 0L40.48 0M45.24 0L48.1 0' +
        'M54.76 0L59.52 0M62.38 0L69.05 0M73.81 0L76.67 0M83.33 0L88.1 0M90.95 0L97.62 0'
    )
  })

  test('a loop one dash runs all the way round closes where it meets itself', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 40 },
      { x: 0, y: 40 }
    ]
    const sides = square.map((_, i) => ({ start: i, end: (i + 1) % square.length }))
    // Too fine a pattern to count draws each side solid, so the dashes join all the way round.
    expect(dashedData(square, sides, [0.001, 0.001])).toBe('M0 0L40 0L40 40L0 40L0 0Z')
  })

  test('a gradient line keeps its own cap off the line, where a translucent stop would darken', () => {
    const svg = svgOf((graph, pageId) => {
      const vectorNetwork = straightNetwork({ x: 0, y: 0 }, { x: 100, y: 0 })
      vectorNetwork.vertices[0].strokeCap = 'ROUND'
      const path = graph.createNode('VECTOR', pageId, {
        width: 100,
        height: 0,
        vectorNetwork,
        strokes: [
          {
            type: 'GRADIENT_LINEAR',
            color: { r: 0, g: 0, b: 0, a: 1 },
            weight: 20,
            opacity: 1,
            visible: true,
            align: 'CENTER',
            gradientStops: [
              { position: 0, color: { r: 0, g: 0, b: 0, a: 0.5 } },
              { position: 1, color: { r: 0, g: 0, b: 0, a: 1 } }
            ],
            gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
          }
        ]
      })
      return [path.id]
    })
    // A half circle past the line's start, not a whole one reaching back over it.
    expect(svg).toContain('M0 10A10 10 0 0 1 0 -10Z')
    expect(svg).not.toContain('A10 10 0 0 1 0 10Z')
  })

  // A curve that sets off at no speed: [10000, 10000] fitted to its 10 000 px gives dashes from
  // 0 to 2500 and from 7500 on, which sampling its length too coarsely misplaces.
  test('a dash on a curve ends where its length says, to a hundredth of a pixel', () => {
    const data = dashedData(
      [
        { x: 0, y: 0 },
        { x: 10_000, y: 0 }
      ],
      [{ start: 0, end: 1, tangentEnd: { x: -10_000, y: 0 } }],
      [10_000, 10_000]
    )
    expect(data).toMatch(/ 2500 0M7500 0C/)
  })

  test('stroke cap and join', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('RECTANGLE', firstPageId(graph), {
      width: 100,
      height: 100,
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          weight: 3,
          opacity: 1,
          visible: true,
          align: 'CENTER' as const,
          cap: 'ROUND',
          join: 'BEVEL'
        }
      ]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('stroke-linecap="round"')
    expect(result).toContain('stroke-linejoin="bevel"')
  })

  test('multiple nodes', () => {
    const graph = makeSceneGraph('Page 1')
    const a = graph.createNode('RECTANGLE', firstPageId(graph), {
      x: 0,
      y: 0,
      width: 50,
      height: 50,
      fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    const b = graph.createNode('ELLIPSE', firstPageId(graph), {
      x: 60,
      y: 0,
      width: 40,
      height: 40,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 1, visible: true }]
    })
    const result = exportSVGOrThrow(graph, [a.id, b.id])
    expect(result).toContain('viewBox="0 0 100 50"')
    expect(result).toContain('<rect')
    expect(result).toContain('<ellipse')
  })

  test('flip transforms', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('RECTANGLE', firstPageId(graph), {
      width: 100,
      height: 50,
      flipX: true,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('scale(-1, 1)')
  })

  test('stroke opacity', () => {
    const graph = makeSceneGraph('Page 1')
    const node = graph.createNode('RECTANGLE', firstPageId(graph), {
      width: 100,
      height: 100,
      strokes: [
        {
          type: 'SOLID',
          color: { r: 1, g: 0, b: 0, a: 1 },
          weight: 1,
          opacity: 0.5,
          visible: true,
          align: 'CENTER' as const
        }
      ]
    })
    const result = exportSVGOrThrow(graph, [node.id])
    expect(result).toContain('stroke-opacity="0.5"')
  })

  test('vector network fallback emits fill-rule per region winding rule', () => {
    const still = { x: 0, y: 0 }
    const svg = svgOf((graph, pageId) => [
      graph.createNode('VECTOR', pageId, {
        width: 80,
        height: 40,
        fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
        vectorNetwork: {
          vertices: [
            { x: 0, y: 0 },
            { x: 40, y: 0 },
            { x: 40, y: 40 },
            { x: 0, y: 40 },
            { x: 10, y: 10 },
            { x: 30, y: 10 },
            { x: 30, y: 30 },
            { x: 10, y: 30 },
            { x: 50, y: 0 },
            { x: 80, y: 0 },
            { x: 80, y: 40 }
          ],
          segments: [
            { start: 0, end: 1, tangentStart: still, tangentEnd: still },
            { start: 1, end: 2, tangentStart: still, tangentEnd: still },
            { start: 2, end: 3, tangentStart: still, tangentEnd: still },
            { start: 3, end: 0, tangentStart: still, tangentEnd: still },
            { start: 4, end: 5, tangentStart: still, tangentEnd: still },
            { start: 5, end: 6, tangentStart: still, tangentEnd: still },
            { start: 6, end: 7, tangentStart: still, tangentEnd: still },
            { start: 7, end: 4, tangentStart: still, tangentEnd: still },
            { start: 8, end: 9, tangentStart: still, tangentEnd: still },
            { start: 9, end: 10, tangentStart: still, tangentEnd: still },
            { start: 10, end: 8, tangentStart: still, tangentEnd: still }
          ],
          regions: [
            {
              windingRule: 'EVENODD',
              loops: [
                [0, 1, 2, 3],
                [4, 5, 6, 7]
              ]
            },
            { windingRule: 'NONZERO', loops: [[8, 9, 10]] }
          ]
        }
      }).id
    ])
    const exportedPaths = paths(svg)
    expect(exportedPaths).toHaveLength(2)
    expect(exportedPaths[0]).toContain('fill-rule="evenodd"')
    expect(exportedPaths[1]).not.toContain('fill-rule=')
  })

  test('empty vector network regions do not fall back to a filled rectangle', () => {
    const graph = makeSceneGraph('Page 1')
    const frame = graph.createNode('FRAME', firstPageId(graph), {
      width: 100,
      height: 100,
      fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }]
    })
    const emptyRegionVector = graph.createNode('VECTOR', frame.id, {
      width: 80,
      height: 40,
      fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
      vectorNetwork: {
        vertices: [],
        segments: [],
        regions: [{ windingRule: 'NONZERO', loops: [] }]
      }
    })
    const emptyNetworkVector = graph.createNode('VECTOR', frame.id, {
      width: 80,
      height: 40,
      fills: [{ type: 'SOLID', color: { r: 0, g: 1, b: 0, a: 1 }, opacity: 1, visible: true }],
      vectorNetwork: {
        vertices: [],
        segments: [],
        regions: []
      }
    })

    expect(renderNodeSVGElement(graph, emptyRegionVector, {})).toBeNull()
    expect(renderNodeSVGElement(graph, emptyNetworkVector, {})).toBeNull()
    const exported = exportSVGOrThrow(graph, [frame.id])
    expect(exported).not.toMatch(/#ff0000/i)
    expect(exported).not.toMatch(/#00ff00/i)
    expect(exported).not.toContain('width="80"')
  })
})

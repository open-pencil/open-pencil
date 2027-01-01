import { describe, expect, test } from 'bun:test'

import type { VectorNetwork } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { mergeVectorNetworks } from '@open-pencil/scene-graph/vector-network'
import { firstPageId, makeSceneGraph } from '@open-pencil/test-support/scene'

import { renderNodeSVGElement } from '#core/io/formats/svg/export'

import { BLACK_STROKE, exportSVGOrThrow, paths, solid, svgOf } from '../helpers'

function square(x: number, y: number, size: number): Vector[] {
  return [
    { x, y },
    { x: x + size, y },
    { x: x + size, y: y + size },
    { x, y: y + size }
  ]
}

/** The vertices and straight segments of closed loops, one after another. */
function loopsNetwork(loops: Vector[][]): Pick<VectorNetwork, 'vertices' | 'segments'> {
  const networks = loops.map((points) => ({
    vertices: points,
    segments: points.map((_, index) => ({
      start: index,
      end: (index + 1) % points.length,
      tangentStart: { x: 0, y: 0 },
      tangentEnd: { x: 0, y: 0 }
    })),
    regions: []
  }))
  const { vertices, segments } = mergeVectorNetworks(networks)
  return { vertices, segments }
}

describe('vector regions without fill geometry', () => {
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

  test('strokes of regions without fill geometry go over every fill', () => {
    const svg = svgOf((graph, pageId) => [
      graph.createNode('VECTOR', pageId, {
        width: 80,
        height: 40,
        fills: [solid(1, 0, 0, 1, 1)],
        strokes: [BLACK_STROKE],
        vectorNetwork: {
          ...loopsNetwork([square(0, 0, 40), square(40, 0, 40)]),
          regions: [
            { windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] },
            { windingRule: 'NONZERO', loops: [[4, 5, 6, 7]] }
          ]
        }
      }).id
    ])
    const left = 'd="M0 0L40 0L40 40L0 40L0 0Z"'
    const right = 'd="M40 0L80 0L80 40L40 40L40 0Z"'
    expect(paths(svg)).toEqual([
      `<path ${left} fill="#FF0000" stroke="none" stroke-width="2"/>`,
      `<path ${right} fill="#FF0000" stroke="none" stroke-width="2"/>`,
      `<path ${left} fill="none" stroke="#000000" stroke-width="2"/>`,
      `<path ${right} fill="none" stroke="#000000" stroke-width="2"/>`
    ])
  })

  test('a background blur keeps the hole of an even-odd region without fill geometry', () => {
    const svg = svgOf((graph, pageId) => [
      graph.createNode('VECTOR', pageId, {
        width: 40,
        height: 40,
        fills: [solid(1, 0, 0, 1, 0.5)],
        effects: [
          {
            type: 'BACKGROUND_BLUR',
            color: { r: 0, g: 0, b: 0, a: 1 },
            offset: { x: 0, y: 0 },
            radius: 4,
            spread: 0,
            visible: true
          }
        ],
        vectorNetwork: {
          ...loopsNetwork([square(0, 0, 40), square(10, 10, 20)]),
          regions: [
            {
              windingRule: 'EVENODD',
              loops: [
                [0, 1, 2, 3],
                [4, 5, 6, 7]
              ]
            }
          ]
        }
      }).id
    ])
    expect(paths(svg)[0]).toBe(
      '<path d="M0 0L40 0L40 40L0 40L0 0ZM10 10L30 10L30 30L10 30L10 10Z" clip-rule="evenodd"/>'
    )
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

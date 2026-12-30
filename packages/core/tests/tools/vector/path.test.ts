import { describe, expect, test } from 'bun:test'

import { outlineCommandsBlob } from '#core-tests/helpers/saved-glyphs'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { renderNodesToSVG } from '@open-pencil/core/io/formats/svg'
import { ALL_TOOLS } from '@open-pencil/core/tools'
import { SceneGraph } from '@open-pencil/scene-graph'

const pathSet = ALL_TOOLS.find((tool) => tool.name === 'set_path')
if (!pathSet) throw new Error('set_path tool missing')

function setup() {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const node = graph.createNode('VECTOR', graph.getPages()[0].id, { name: 'Path' })
  return { graph, figma, id: node.id }
}

describe('set_path', () => {
  test('writes a normalized vector network', () => {
    const { graph, figma, id } = setup()
    const path = JSON.stringify({
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 }
      ],
      segments: [{ start: 0, end: 1 }]
    })
    expect(pathSet.execute(figma, { id, path })).toEqual({ id })
    expect(graph.getNode(id)?.vectorNetwork).toEqual({
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 }
      ],
      segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
      regions: []
    })
  })

  test('clears stale baked fillGeometry and strokeGeometry so exports reflect the new path', () => {
    const { graph, figma, id } = setup()
    const staleBlob = outlineCommandsBlob([
      [0, 0],
      [50, 0],
      [50, 50],
      [0, 50]
    ])
    graph.updateNode(id, {
      width: 50,
      height: 50,
      fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          weight: 2,
          opacity: 1,
          visible: true,
          align: 'CENTER'
        }
      ],
      fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: staleBlob }],
      strokeGeometry: [{ windingRule: 'NONZERO', commandsBlob: staleBlob }]
    })
    const path = JSON.stringify({
      vertices: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 30 }
      ],
      segments: [
        { start: 0, end: 1 },
        { start: 1, end: 2 },
        { start: 2, end: 0 }
      ],
      regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }]
    })
    expect(pathSet.execute(figma, { id, path })).toEqual({ id })
    expect(graph.getNode(id)?.fillGeometry).toEqual([])
    expect(graph.getNode(id)?.strokeGeometry).toEqual([])
    const svg = renderNodesToSVG(graph, graph.getPages()[0].id, [id])
    expect(svg).toContain('20 30')
    expect(svg).not.toContain('50 50')
  })

  test.each([
    ['malformed JSON', '{"vertices": [', 'Invalid VectorNetwork JSON'],
    ['a non-object', '42', 'Invalid VectorNetwork: network must be an object'],
    [
      'an out-of-range segment',
      JSON.stringify({ vertices: [{ x: 0, y: 0 }], segments: [{ start: 0, end: 4 }] }),
      'Invalid VectorNetwork: segment[0]: end index 4 out of range'
    ],
    [
      'a malformed tangent',
      JSON.stringify({
        vertices: [
          { x: 0, y: 0 },
          { x: 1, y: 1 }
        ],
        segments: [{ start: 0, end: 1, tangentStart: { x: 'a', y: 0 } }]
      }),
      'Invalid VectorNetwork: segment[0]: tangentStart must contain finite x and y numbers'
    ]
  ])('rejects %s without touching the node', (_label, path, error) => {
    const { graph, figma, id } = setup()
    const before = graph.getNode(id)?.vectorNetwork
    expect(pathSet.execute(figma, { id, path })).toEqual({ error })
    expect(graph.getNode(id)?.vectorNetwork).toEqual(before)
  })
})

describe('transform_path', () => {
  const pathTransform = ALL_TOOLS.find((tool) => tool.name === 'transform_path')
  if (!pathTransform) throw new Error('transform_path tool missing')

  function line() {
    const { graph, figma, id } = setup()
    graph.updateNode(id, {
      width: 10,
      height: 10,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 4, y: 2 }
        ],
        segments: [{ start: 0, end: 1, tangentStart: { x: 1, y: 1 }, tangentEnd: { x: -1, y: 0 } }],
        regions: []
      }
    })
    return { graph, figma, id }
  }

  test('scales about the centre, then flips, then moves', () => {
    const { graph, figma, id } = line()
    pathTransform.execute(figma, { id, scale: 2, flip: 'horizontal', move: { dx: 1, dy: -1 } })
    const network = graph.getNode(id)?.vectorNetwork
    // Scaled: (-5, -5), (3, -1); flipped across width 10: (15, -5), (7, -1); then moved.
    expect(network?.vertices).toEqual([
      { x: 16, y: -6 },
      { x: 8, y: -2 }
    ])
    expect(network?.segments[0]).toMatchObject({
      tangentStart: { x: -2, y: 2 },
      tangentEnd: { x: 2, y: 0 }
    })
  })

  test('asks for a transform when given none', () => {
    const { graph, figma, id } = line()
    const before = graph.getNode(id)?.vectorNetwork
    expect(pathTransform.execute(figma, { id })).toEqual({ error: 'Pass scale, flip, or move' })
    expect(graph.getNode(id)?.vectorNetwork).toEqual(before)
  })

  test('clears stale baked fillGeometry and strokeGeometry so exports reflect the transformed path', () => {
    const { graph, figma, id } = setup()
    const staleBlob = outlineCommandsBlob([
      [0, 0],
      [50, 0],
      [50, 50],
      [0, 50]
    ])
    graph.updateNode(id, {
      width: 50,
      height: 50,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 1, visible: true }],
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          weight: 2,
          opacity: 1,
          visible: true,
          align: 'CENTER'
        }
      ],
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 4, y: 0 },
          { x: 4, y: 2 }
        ],
        segments: [
          { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 2, end: 0, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
        ],
        regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }]
      },
      fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: staleBlob }],
      strokeGeometry: [{ windingRule: 'NONZERO', commandsBlob: staleBlob }]
    })
    expect(pathTransform.execute(figma, { id, move: { dx: 10, dy: 20 } })).toEqual({
      id,
      scale: undefined,
      flip: undefined,
      move: { dx: 10, dy: 20 }
    })
    expect(graph.getNode(id)?.fillGeometry).toEqual([])
    expect(graph.getNode(id)?.strokeGeometry).toEqual([])
    const svg = renderNodesToSVG(graph, graph.getPages()[0].id, [id])
    expect(svg).toContain('14 22')
    expect(svg).not.toContain('50 50')
  })
})

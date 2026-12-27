import { describe, expect, test } from 'bun:test'

import { moveTo } from '#core-tests/io/formats/svg/export/helpers'

import type { DesignElement, DesignNode } from '@open-pencil/dom-css/export'
import { SceneGraph, type Fill, type SceneNode } from '@open-pencil/scene-graph'
import { parseColor } from '@open-pencil/scene-graph/color'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

import { buildIconData } from '#core/icons/artwork'
import { placeIcon } from '#core/icons/render'
import { renderNodesToHTML } from '#core/io/formats/html'
import { vectorElement } from '#core/io/formats/html/vectors'

const gradient: Fill = {
  type: 'GRADIENT_LINEAR',
  color: { r: 1, g: 0, b: 0, a: 1 },
  visible: true,
  opacity: 1,
  gradientStops: [
    { color: { r: 1, g: 0, b: 0, a: 1 }, position: 0 },
    { color: { r: 0, g: 0, b: 1, a: 1 }, position: 1 }
  ],
  gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
}

describe('vector layers in HTML export', () => {
  test('draw a boolean operation as its combined shape', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 60, height: 60 })
    const blue: Fill = { ...gradient, type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 } }
    const boolean = graph.createNode('BOOLEAN_OPERATION', frame.id, {
      width: 40,
      height: 40,
      booleanOperation: 'SUBTRACT',
      fills: [{ ...blue, color: { r: 1, g: 0, b: 0, a: 1 } }]
    })
    graph.createNode('RECTANGLE', boolean.id, { width: 40, height: 40, fills: [blue] })
    graph.createNode('RECTANGLE', boolean.id, {
      x: 10,
      y: 10,
      width: 20,
      height: 20,
      fills: [blue]
    })

    const { html } = await renderNodesToHTML(graph, [frame.id])
    const svg = expectDefined(/<svg[\s\S]*<\/svg>/.exec(html))[0]
    expect(svg).not.toMatch(/#0000ff/i)
    expect(svg.match(/<path /g)).toHaveLength(1)
    expect(svg.match(/ d="([^"]*)"/)?.[1].match(/M/g)).toHaveLength(2)
  })

  test('animate the fill of a dashed path, drawn apart from its dashes', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 120, height: 80 })
    const blue: Fill = { ...gradient, type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 } }
    graph.createNode('VECTOR', frame.id, {
      width: 80,
      height: 40,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 80, y: 0 },
          { x: 80, y: 40 }
        ],
        segments: [
          { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
        ],
        regions: []
      },
      fills: [blue],
      strokes: [{ ...blue, weight: 2, align: 'CENTER', dashPattern: [8, 4] }],
      keyframeTracks: {
        'fills/0/opacity': {
          operation: 'SET',
          keyframes: [0, 1].map((time) => ({
            time,
            value: { type: 'FLOAT' as const, value: 1 - time },
            easing: easingPreset('LINEAR')
          }))
        }
      }
    })

    const { html } = await renderNodesToHTML(graph, [frame.id])
    const svg = expectDefined(/<svg[\s\S]*<\/svg>/.exec(html))[0]
    // The whole path filled and its fitted dashes stroked, the paint on the drawing for both.
    expect(svg.match(/<path /g)).toHaveLength(2)
    expect(svg).not.toMatch(/<path [^>]*fill="#/i)
    expect(html).toMatch(/@keyframes[^}]*--op-paint-fill-opacity:/)
  })

  test('animate the first of several fills, which keeps the others still', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 120, height: 80 })
    const solid = (r: number, b: number): Fill => ({
      ...gradient,
      type: 'SOLID',
      color: { r, g: 0, b, a: 1 },
      opacity: 0.5
    })
    graph.createNode('VECTOR', frame.id, {
      width: 80,
      height: 40,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 80, y: 0 },
          { x: 80, y: 40 }
        ],
        segments: [
          { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 2, end: 0, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
        ],
        regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }]
      },
      fills: [solid(0, 1), solid(1, 0)],
      strokes: [],
      keyframeTracks: {
        'fills/0/opacity': {
          operation: 'SET',
          keyframes: [0, 1].map((time) => ({
            time,
            value: { type: 'FLOAT' as const, value: 1 - time },
            easing: easingPreset('LINEAR')
          }))
        }
      }
    })

    const { html } = await renderNodesToHTML(graph, [frame.id])
    const svg = expectDefined(/<svg[\s\S]*<\/svg>/.exec(html))[0]
    // The blue fill below takes the drawing's paint; the red one above keeps its own.
    expect(svg.match(/<path /g)).toHaveLength(2)
    expect(svg.match(/var\(--op-paint-fill\)/g)).toHaveLength(1)
    expect(svg).toMatch(/<path [^>]*fill="#FF0000"/i)
    expect(html).toMatch(/@keyframes[^}]*--op-paint-fill-opacity:/)
  })

  test('animate the stroke of a translucent path with heads, which keep its colour', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 120, height: 80 })
    graph.createNode('VECTOR', frame.id, {
      width: 80,
      height: 0,
      fills: [],
      strokeCap: 'TRIANGLE_FILLED',
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 80, y: 0 }
        ],
        segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
        regions: []
      },
      strokes: [
        {
          type: 'SOLID',
          color: { r: 1, g: 0, b: 0, a: 1 },
          opacity: 0.5,
          visible: true,
          weight: 4,
          align: 'CENTER'
        }
      ],
      keyframeTracks: {
        'strokes/0/opacity': {
          operation: 'SET',
          keyframes: [0, 1].map((time) => ({
            time,
            value: { type: 'FLOAT' as const, value: 1 - time },
            easing: easingPreset('LINEAR')
          }))
        }
      }
    })

    const { html } = await renderNodesToHTML(graph, [frame.id])
    const svg = expectDefined(/<svg[\s\S]*<\/svg>/.exec(html))[0]
    // The line and its heads opaque in one group, which takes the stroke's opacity once.
    expect(svg.match(/style="opacity: var\(--op-paint-stroke-opacity\)"/g)).toHaveLength(1)
    expect(svg.match(/style="fill: var\(--op-paint-stroke\)"/g)).toHaveLength(2)
    expect(svg).not.toContain('stroke-opacity=')
    expect(html).toMatch(/@keyframes[^}]*--op-paint-stroke-opacity: 1/)
  })

  test('draw their paths as inline SVG with def ids of their own', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Card',
      width: 200,
      height: 100
    })
    for (const x of [0, 100])
      graph.createNode('STAR', frame.id, {
        name: 'Star',
        x,
        width: 80,
        height: 80,
        fills: [gradient]
      })

    const { html } = await renderNodesToHTML(graph, [frame.id])
    expect(html.match(/<svg/g)?.length).toBe(2)
    expect(html.match(/<polygon points=/g)?.length).toBe(2)
    expect(html).toContain('overflow: visible')
    // Each SVG's gradient has its own id, and each SVG fills with its own.
    const ids = [...html.matchAll(/<linearGradient[^>]* id="([^"]+)"/g)].map((match) => match[1])
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
    for (const id of ids) expect(html).toContain(`url(#${id})`)
  })

  test('keep def ids apart for layer ids that differ only in punctuation', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Card',
      width: 200,
      height: 100
    })
    for (const [id, x] of [
      ['a:b', 0],
      ['a-b', 100]
    ] as const)
      graph.createNodeWithId(id, 'STAR', frame.id, {
        name: 'Star',
        x,
        width: 80,
        height: 80,
        fills: [gradient]
      })

    const { html } = await renderNodesToHTML(graph, [frame.id])
    const ids = [...html.matchAll(/<linearGradient[^>]* id="([^"]+)"/g)].map((match) => match[1])
    expect(new Set(ids).size).toBe(2)
  })

  test('give a straight line a viewport to draw its stroke in', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Card',
      width: 200,
      height: 100
    })
    graph.createNode('VECTOR', frame.id, {
      name: 'Rule',
      width: 120,
      height: 0,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 120, y: 0 }
        ],
        segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
        regions: []
      },
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          weight: 2,
          align: 'CENTER'
        }
      ]
    })
    const { html } = await renderNodesToHTML(graph, [frame.id])
    expect(html).toMatch(/<svg width="120" height="1" viewBox="0 0 120 1"/)
  })
})

describe('icons in HTML export', () => {
  test('draw as one SVG named by the icon, recolored through CSS color', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Card',
      width: 100,
      height: 100
    })
    const body =
      '<path fill="currentColor" d="M0 0h12v12H0z"/><path fill="#ff0000" d="M12 12h12v12H12z"/>'
    const icon = buildIconData({ body, width: 24, height: 24 }, 'test', 'icon', 24)
    placeIcon(graph, frame.id, icon, { size: 24, color: parseColor('#4f46e5') })

    const { html } = await renderNodesToHTML(graph, [frame.id])
    expect(html.match(/<svg/g)?.length).toBe(1)
    expect(html).toContain('data-icon="test:icon"')
    expect(html).toMatch(/<svg[^>]*style="[^"]*color: #4F46E5/)
    // The tinted path follows the color; the red one keeps its own.
    expect(html).toContain('fill="currentColor"')
    expect(html).toContain('fill="#FF0000"')
  })

  test('an icon whose paths were edited draws its paths, no longer named as the icon', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const icon = buildIconData(
      { body: '<path fill="currentColor" d="M0 0h24v24H0z"/>', width: 24, height: 24 },
      'test',
      'icon',
      24
    )
    const frame = placeIcon(graph, page, icon, { size: 24, color: parseColor('#000000') })
    graph.createNode('RECTANGLE', frame.id, {
      width: 4,
      height: 4,
      fills: [{ type: 'SOLID', color: parseColor('#16a34a'), opacity: 1, visible: true }]
    })

    const { html } = await renderNodesToHTML(graph, [frame.id])
    expect(html).not.toContain('data-icon')
    expect(html.match(/<svg/g)?.length).toBe(1)
    // The added layer is drawn with the icon's own path.
    expect(html).toContain('fill="#16A34A"')
    expect(html).toContain('fill="currentColor"')
  })
})

const trimmed = {
  'motion/trimEnd': {
    operation: 'SET' as const,
    keyframes: [
      { time: 0, value: { type: 'FLOAT' as const, value: 0 }, easing: easingPreset('LINEAR') },
      { time: 1, value: { type: 'FLOAT' as const, value: 1 }, easing: easingPreset('LINEAR') }
    ]
  }
}

function shapesIn(node: DesignNode): DesignElement[] {
  if (node.type !== 'element') return []
  return [...(node.tagName === 'svg' ? [] : [node]), ...node.children.flatMap(shapesIn)]
}

/** The shapes the HTML vector renderer draws a layer with `fields` as. */
function drawnShapes(type: 'VECTOR' | 'LINE', fields: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const black = { r: 0, g: 0, b: 0, a: 1 }
  const node = graph.createNode(type, graph.getPages()[0].id, {
    width: 80,
    height: 40,
    strokes: [
      { type: 'SOLID', color: black, opacity: 1, visible: true, weight: 3, align: 'CENTER' }
    ],
    ...fields
  })
  return shapesIn(expectDefined(vectorElement(graph, node), 'drawing'))
}

const network = {
  vertices: [
    { x: 0, y: 0 },
    { x: 80, y: 40 }
  ],
  segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
  regions: []
}
const outline = [{ windingRule: 'NONZERO' as const, commandsBlob: moveTo(1, 1) }]
const isOutline = (shape: DesignElement) => shape.attrs.d === 'M1 1'

describe('a layer its timeline trims, as the HTML vector renderer draws it', () => {
  test('a saved stroke outline draws as is while nothing trims it', () => {
    const shapes = drawnShapes('VECTOR', { vectorNetwork: network, strokeGeometry: outline })
    expect(shapes.some(isOutline)).toBe(true)
  })

  test('a trimmed vector strokes its path, not the outline saved for the whole stroke', () => {
    const shapes = drawnShapes('VECTOR', {
      vectorNetwork: network,
      strokeGeometry: outline,
      keyframeTracks: trimmed
    })
    expect(shapes.some(isOutline)).toBe(false)
    expect(shapes.some((shape) => (shape.attrs.stroke ?? 'none') !== 'none')).toBe(true)
  })

  test('a trimmed dashed path keeps one line with its dashes, for the trim to run along', () => {
    const black = { r: 0, g: 0, b: 0, a: 1 }
    const shapes = drawnShapes('VECTOR', {
      vectorNetwork: network,
      keyframeTracks: trimmed,
      strokes: [
        {
          type: 'SOLID',
          color: black,
          opacity: 1,
          visible: true,
          weight: 3,
          align: 'CENTER',
          dashPattern: [8, 4]
        }
      ]
    })
    const stroked = shapes.filter((shape) => (shape.attrs.stroke ?? 'none') !== 'none')
    expect(stroked.map((shape) => [shape.attrs.d, shape.attrs['stroke-dasharray']])).toEqual([
      ['M0 0L80 40', '8 4']
    ])
  })

  test('a trimmed dashed path pulled back under its head keeps its dashes', () => {
    const shapes = drawnShapes('VECTOR', {
      vectorNetwork: network,
      keyframeTracks: trimmed,
      strokeCap: 'TRIANGLE_FILLED',
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          weight: 3,
          align: 'CENTER',
          dashPattern: [8, 4]
        }
      ]
    })
    const stroked = shapes.filter((shape) => (shape.attrs.stroke ?? 'none') !== 'none')
    expect(stroked.map((shape) => shape.attrs['stroke-dasharray'])).toEqual(['8 4'])
  })

  test('a trimmed line is stroked along its whole length', () => {
    const [line] = drawnShapes('LINE', { height: 0, keyframeTracks: trimmed })
    expect(line.tagName).toBe('line')
    expect([line.attrs.x1, line.attrs.x2]).toEqual(['0', '80'])
  })
})

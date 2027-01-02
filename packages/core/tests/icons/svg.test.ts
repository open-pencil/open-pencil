import { describe, expect, test } from 'bun:test'

import type { Fill, VectorNetwork, VectorSegment } from '@open-pencil/scene-graph'
import { computeAccurateBounds } from '@open-pencil/scene-graph/geometry'
import { gradientPoint } from '@open-pencil/scene-graph/gradient'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { maxOf, minOf } from '@open-pencil/std/arrays'
import { expectDefined } from '@open-pencil/test-support/assert'

import { buildIconData, svgIconPaths } from '#core/icons/artwork'
import { extractPaths, extractSVGContent, extractSVGContentFromElements } from '#core/icons/svg'
import { parseSVGSize, parseSVGViewBox } from '#core/io/formats/svg/metadata'
import { vectorizeSVGContent } from '#core/vector/vectorize/svg/to-vectors'
import {
  resolveSVGViewportMapping,
  type SVGViewportMapping
} from '#core/vector/vectorize/svg/transform'

/** A viewport that scales user units by `scaleX` and `scaleY` from the origin. */
function scaling(scaleX: number, scaleY = scaleX) {
  return resolveSVGViewportMapping(
    { x: 0, y: 0, width: 1, height: 1 },
    { width: scaleX, height: scaleY },
    { preserveAspectRatio: 'none' }
  )
}

/** SVG markup placed through `viewport`, as pasted SVG and icons both place it. */
function vectorized(svgBody: string, viewport: SVGViewportMapping) {
  return vectorizeSVGContent(extractSVGContent(svgBody), viewport).paths
}

describe('SVG XML parsing', () => {
  test('reads quoted root metadata through the XML parser', () => {
    const svg = `<svg width='120' height="80" viewBox='10 20 300 200'><path d='M0 0'/></svg>`

    expect(parseSVGSize(svg)).toEqual({ width: 120, height: 80 })
    expect(parseSVGViewBox(svg)).toEqual({ x: 10, y: 20, width: 300, height: 200 })
  })

  test('walks nested groups with inherited presentation and transforms', () => {
    const paths = extractPaths(`
      <g fill="#ff0000" transform="translate(4 5)">
        <path d="M0 0L10 0L10 10Z" />
        <g stroke="#0000ff" stroke-width="2" transform="scale(2)">
          <line x1="0" y1="0" x2="4" y2="4" />
        </g>
      </g>
      <defs><path d="M20 20L30 30" /></defs>
    `)

    expect(paths).toHaveLength(2)
    expect(paths[0]).toMatchObject({ fill: '#ff0000', transform: 'translate(4 5)' })
    expect(paths[1]).toMatchObject({
      fill: '#ff0000',
      stroke: '#0000ff',
      strokeWidth: 2,
      transform: 'translate(4 5) scale(2)'
    })
  })

  test('converts parsed element primitives through the shared SVG pipeline', () => {
    const { paths } = extractSVGContentFromElements(
      [
        {
          type: 'g',
          props: { transform: 'translate(4 5)' },
          children: [
            { type: 'circle', props: { cx: 10, cy: 10, r: 5 }, children: [] },
            {
              type: 'rect',
              props: { x: 20, y: 20, width: 10, height: 8, rx: 2, strokeWidth: 3 },
              children: []
            }
          ]
        }
      ],
      { fill: '#ff0000' }
    )

    expect(paths).toHaveLength(2)
    expect(paths[0]).toMatchObject({ fill: '#ff0000', transform: 'translate(4 5)' })
    expect(paths[1]).toMatchObject({
      fill: '#ff0000',
      strokeWidth: 3,
      transform: 'translate(4 5)'
    })
    expect(paths.every((path) => path.d.length > 0)).toBe(true)
  })

  test("reads JSX's camelCase props as the SVG attributes they name", () => {
    const { paths } = extractSVGContentFromElements([
      {
        type: 'path',
        props: {
          d: 'M0 0L10 10',
          stroke: '#000000',
          strokeLinecap: 'round',
          strokeLinejoin: 'bevel',
          strokeOpacity: 0.5,
          fillRule: 'evenodd',
          fillOpacity: 0.25
        },
        children: []
      }
    ])
    expect(paths[0]).toMatchObject({
      strokeCap: 'round',
      strokeJoin: 'bevel',
      strokeOpacity: 0.5,
      fillRule: 'EVENODD',
      fillOpacity: 0.25
    })
  })

  test("keeps a prop named like an object's own as it is written", () => {
    expect(() =>
      extractSVGContentFromElements([
        {
          type: 'path',
          props: { d: 'M0 0L1 1', constructor: 'x', ['__proto__']: 'y' },
          children: []
        }
      ])
    ).not.toThrow()
  })

  test('scales transformed strokes with the conservative non-uniform axis', () => {
    const [uniform] = vectorized(
      '<line x1="0" y1="0" x2="4" y2="0" stroke="black" stroke-width="3" transform="scale(2)" />',
      scaling(1)
    )
    const [nonUniform] = vectorized(
      '<line x1="0" y1="0" x2="4" y2="0" stroke="black" stroke-width="3" transform="scale(4 2)" />',
      scaling(1)
    )

    expect(uniform?.strokes[0]?.weight).toBe(6)
    expect(nonUniform?.strokes[0]?.weight).toBe(6)
  })

  test('reads currentColor in any case as the tint an icon color fills', () => {
    const [path] = extractPaths('<path fill="currentcolor" stroke="CurrentColor" d="M0 0h4v4H0z"/>')

    expect(path).toMatchObject({ fill: 'currentColor', stroke: 'currentColor' })
  })

  test('paints currentColor in the color an element sets or inherits, as browsers do', () => {
    const paths = extractPaths(
      '<g color="#f00"><path fill="currentColor" d="M0 0h1v1H0z"/>' +
        '<g style="color: #00f" fill="currentColor"><path d="M0 0h1v1H0z"/></g>' +
        '<path d="M0 0h1v1H0z"/></g>'
    )

    // The second fill is inherited as currentColor and takes its own element's color; a path
    // with no fill keeps the host's color, as SVG's initial fill is not currentColor.
    expect(paths.map((path) => path.fill)).toEqual(['#f00', '#00f', 'currentColor'])
  })

  test('does not interpret attribute-like path text as markup', () => {
    const paths = extractPaths(`<path d="M0 0L10 10" data-note="fill='red' stroke='blue'"/>`)

    expect(paths).toHaveLength(1)
    expect(paths[0]).toMatchObject({ fill: 'currentColor', stroke: null })
  })

  test('reads xlink:href in a body whose wrapping svg declares xlink, as an icon body does', () => {
    expect(
      extractPaths('<defs><path id="p" d="M0 0h4v4H0z"/></defs><use xlink:href="#p"/>')
    ).toHaveLength(1)
  })

  test('fits a symbol drawn through <use> to the viewport, by its viewBox', () => {
    const extent = (markup: string) => {
      const [path] = svgIconPaths(
        extractSVGContent(markup),
        { x: 0, y: 0, width: 16, height: 16 },
        {
          width: 16,
          height: 16
        }
      )
      const xs = path.vectorNetwork.vertices.map((vertex) => vertex.x)
      const ys = path.vectorNetwork.vertices.map((vertex) => vertex.y)
      return [minOf(xs), minOf(ys), maxOf(xs), maxOf(ys)]
    }
    const symbol =
      '<defs><symbol id="s" viewBox="0 0 10 10"><rect width="10" height="10"/></symbol></defs>'

    expect(extent(`<svg width="16" height="16">${symbol}<use href="#s"/></svg>`)).toEqual([
      0, 0, 16, 16
    ])
    // A wider viewport centers it, as xMidYMid meet does; the use's own size wins over it.
    expect(
      extent(`<svg width="16" height="16">${symbol}<use href="#s" width="8" height="4"/></svg>`)
    ).toEqual([2, 0, 6, 4])
    // Percentages take their share of the viewport.
    expect(
      extent(`<svg width="16" height="16">${symbol}<use href="#s" width="50%" height="50%"/></svg>`)
    ).toEqual([0, 0, 8, 8])
  })

  test('rejects malformed SVG documents', () => {
    expect(extractPaths('<path d="M0 0"><g>')).toEqual([])
    expect(parseSVGViewBox('<svg viewBox="0 0 20 20">')).toBeNull()
  })
})

describe('SVG shapes and lengths', () => {
  /** The box a shape draws in, in user units. */
  function box(shape: string) {
    const [path] = vectorized(`<svg viewBox="0 0 400 400">${shape}</svg>`, scaling(1))
    return computeAccurateBounds(expectDefined(path, 'shape').vectorNetwork)
  }

  test.each([
    ['numbers that touch', 'polygon', '0-5 10-5 10,10', { x: 0, y: -5, width: 10, height: 15 }],
    ['a number left over', 'polyline', '0,0 10,0 10,10 5', { x: 0, y: 0, width: 10, height: 10 }],
    ['text that is no number', 'polygon', '0,0 10,5 a,90', { x: 0, y: 0, width: 10, height: 5 }]
  ])('reads points with %s', (_, name, points, bounds) => {
    expect(box(`<${name} points="${points}"/>`)).toEqual(bounds)
  })

  test('draws nothing for fewer than two points', () => {
    expect(extractPaths('<polygon points="5,5"/><polyline points=""/><polygon/>')).toEqual([])
  })

  test('closes a polygon whose points end in an error', () => {
    const [path] = extractPaths('<polygon points="0,0 10,0 10,10 5"/>')
    expect(path.d).toEndWith('Z')
  })

  test('converts absolute units to pixels', () => {
    const rect = '<rect x="1pc" width="1in" height="25.4mm"/>'
    expect(box(rect)).toEqual({ x: 16, y: 0, width: 96, height: 96 })
  })

  test('fits a corner radius taken from the other axis to its own side', () => {
    const rect = '<rect width="10" height="40" ry="15"/>'
    expect(box(rect)).toEqual({ x: 0, y: 0, width: 10, height: 40 })
  })

  test('leaves corners square when one radius is zero', () => {
    const [square] = vectorized('<rect width="40" height="40" rx="0" ry="10"/>', scaling(1))
    expect(square.vectorNetwork.vertices).toHaveLength(4)
  })

  test('takes the other radius for a negative one', () => {
    const radii = (attributes: string) =>
      extractPaths(`<rect width="40" height="40" ${attributes}/>`)[0].d
    expect(radii('rx="-3" ry="10"')).toBe(radii('rx="10" ry="10"'))
  })

  test('fits a symbol as its preserveAspectRatio says', () => {
    const use = (align: string) =>
      box(
        `<defs><symbol id="s" viewBox="0 0 10 10" preserveAspectRatio="${align}"><rect width="10" height="10"/></symbol></defs><use href="#s" width="40" height="20"/>`
      )
    expect(use('none')).toEqual({ x: 0, y: 0, width: 40, height: 20 })
    expect(use('xMaxYMid meet')).toEqual({ x: 20, y: 0, width: 20, height: 20 })
  })

  test('clips by a clip-path set in a style attribute', () => {
    const [path] = extractPaths(
      '<clipPath id="c"><rect width="5" height="5"/></clipPath><rect width="9" height="9" style="clip-path: url(#c)"/>'
    )
    expect(path.clipPaths?.map((clip) => clip.id)).toEqual(['c'])
  })
})

const straight = { x: 0, y: 0 }

/**
 * Scale a 24-unit path the way inline SVG does. The default, half size, is the clock from #1577:
 * 11.99 becomes 5.995 and rounding lands it on the start, 6. Pass 1 for an icon drawn at its view box.
 */
function scaledNetwork(d: string, scaleX = 12 / 24, scaleY = scaleX): VectorNetwork {
  const path = expectDefined(
    vectorized(
      `<path d="${d}" fill="none" stroke="#000" stroke-width="2.5"/>`,
      scaling(scaleX, scaleY)
    )[0],
    'scaled path'
  )
  return path.vectorNetwork
}

function span(values: number[]): number {
  return maxOf(values) - minOf(values)
}

function segmentBetween(
  network: VectorNetwork,
  start: Vector,
  end: Vector
): VectorSegment | undefined {
  return network.segments.find((segment) => {
    const from = network.vertices[segment.start]
    const to = network.vertices[segment.end]
    return from?.x === start.x && from.y === start.y && to?.x === end.x && to.y === end.y
  })
}

/** A handle at the two-decimal precision placed SVG paths round to. */
function roundedHandle(
  network: VectorNetwork,
  segment: VectorSegment,
  side: 'start' | 'end'
): Vector {
  const vertex = expectDefined(
    network.vertices[side === 'start' ? segment.start : segment.end],
    'vertex'
  )
  const tangent = side === 'start' ? segment.tangentStart : segment.tangentEnd
  return {
    x: Math.round((vertex.x + tangent.x) * 100) / 100,
    y: Math.round((vertex.y + tangent.y) * 100) / 100
  }
}

/** Where a gradient's axis starts and ends in its vector's unit box, read across the middle. */
function gradientAxis(fill: Fill | undefined) {
  const transform = expectDefined(fill?.gradientTransform, 'gradient transform')
  return [gradientPoint(transform, { x: 0, y: 0.5 }), gradientPoint(transform, { x: 1, y: 0.5 })]
}

const RED_TO_BLUE = '<stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/>'

describe('icon gradients', () => {
  test('places a user-space gradient across the icon box', () => {
    const icon = buildIconData(
      {
        body: `<defs><linearGradient id="a" gradientUnits="userSpaceOnUse" x1="0" x2="16">${RED_TO_BLUE}</linearGradient></defs><path fill="url(#a)" d="M0 8h16v8H0z"/>`,
        width: 16,
        height: 16
      },
      'test',
      'gradient',
      16
    )
    const fill = icon.paths[0]?.fills[0]
    const [start, end] = gradientAxis(fill)

    expect(fill?.gradientStops?.map((stop) => stop.position)).toEqual([0, 1])
    expect(start?.x).toBeCloseTo(0)
    expect(end?.x).toBeCloseTo(1)
  })

  test('spans an objectBoundingBox gradient over its own shape', () => {
    const icon = buildIconData(
      {
        body: `<defs><linearGradient id="a">${RED_TO_BLUE}</linearGradient></defs><path fill="url(#a)" d="M8 0h8v16H8z"/>`,
        width: 16,
        height: 16
      },
      'test',
      'gradient',
      16
    )
    const [start, end] = gradientAxis(icon.paths[0]?.fills[0])

    // The path is placed at its own bounds, which the gradient spans.
    expect(start?.x).toBeCloseTo(0)
    expect(end?.x).toBeCloseTo(1)
  })

  test('takes the stops and attributes a gradient leaves out from the one its href names', () => {
    const icon = buildIconData(
      {
        body:
          `<defs><linearGradient id="stops" gradientUnits="userSpaceOnUse">${RED_TO_BLUE}</linearGradient>` +
          '<linearGradient id="a" xlink:href="#stops" x1="0" x2="16"/></defs><path fill="url(#a)" d="M0 0h16v16H0z"/>',
        width: 16,
        height: 16
      },
      'test',
      'gradient',
      16
    )
    const fill = icon.paths[0]?.fills[0]
    const [start, end] = gradientAxis(fill)

    expect(fill?.gradientStops).toHaveLength(2)
    expect(start?.x).toBeCloseTo(0)
    expect(end?.x).toBeCloseTo(1)
  })
})

describe('buildIconData', () => {
  test('fits an icon of another aspect ratio centered, as the browser draws its SVG', () => {
    const icon = buildIconData(
      { body: '<path d="M0 0H32V16H0Z"/>', width: 32, height: 16 },
      'test',
      'wide',
      16
    )
    const vertices = icon.paths[0]?.vectorNetwork.vertices.map(({ x, y }) => ({ x, y }))
    expect(vertices).toEqual([
      { x: 0, y: 4 },
      { x: 16, y: 4 },
      { x: 16, y: 12 },
      { x: 0, y: 12 }
    ])
  })
})

describe('SVG path placement', () => {
  test('keeps a nearly closed arc when scaling rounds its end onto its start', () => {
    const network = scaledNetwork('M12 3A9 9 0 1 1 11.99 3Z')

    // A collapsed arc is one point. The scaled circle is 9 across.
    expect(network.segments.length).toBeGreaterThan(1)
    expect(span(network.vertices.map((vertex) => vertex.x))).toBe(9)
    expect(span(network.vertices.map((vertex) => vertex.y))).toBe(9)

    const clock = scaledNetwork('M12 3A9 9 0 1 1 11.99 3ZM12 7V12L15 14')
    expect(span(clock.vertices.map((vertex) => vertex.x))).toBe(9)
    expect(span(clock.vertices.map((vertex) => vertex.y))).toBe(9)
    const minute = expectDefined(
      segmentBetween(clock, { x: 6, y: 3.5 }, { x: 6, y: 6 }),
      'minute hand'
    )
    const hour = expectDefined(segmentBetween(clock, { x: 6, y: 6 }, { x: 7.5, y: 7 }), 'hour hand')
    expect(minute.tangentStart).toEqual(straight)
    expect(minute.tangentEnd).toEqual(straight)
    expect(hour.tangentStart).toEqual(straight)
    expect(hour.tangentEnd).toEqual(straight)
  })

  test('keeps the current point as the first control of a smooth curve after an arc', () => {
    const network = scaledNetwork('M12 3A9 9 0 1 1 11.99 3S20 0 24 3')
    const curve = expectDefined(
      network.segments.find((segment) => {
        const end = network.vertices[segment.end]
        return end?.x === 12 && end.y === 1.5
      }),
      'smooth curve'
    )

    // S20 0 24 3 at half scale. The arc's end rounds onto its start, (6, 1.5).
    expect(roundedHandle(network, curve, 'start')).toEqual({ x: 6, y: 1.5 })
    expect(roundedHandle(network, curve, 'end')).toEqual({ x: 10, y: 0 })
    expect(network.vertices[curve.end]).toEqual({ x: 12, y: 1.5 })
  })

  test('keeps a nearly closed arc when identity scaling rounds its end onto its start', () => {
    // 11.996 rounds to 12, the point the arc starts at. Drawn at the view box, the scale is 1.
    const network = scaledNetwork('M12 3A9 9 0 1 1 11.996 3Z', 1)

    expect(network.vertices).toEqual([
      { x: 12, y: 3 },
      { x: 21, y: 12 },
      { x: 12, y: 21 },
      { x: 3, y: 12 }
    ])
    expect(network.segments).toHaveLength(4)
    expect(span(network.vertices.map((vertex) => vertex.x))).toBe(18)
    expect(span(network.vertices.map((vertex) => vertex.y))).toBe(18)
    // A quarter circle's cubic handles are (4/3) * tan(pi/8) times its radius, about 4.97,
    // and perpendicular to the radius from the center.
    const center = { x: 12, y: 12 }
    for (const segment of network.segments) {
      const handles = [
        { vertex: network.vertices[segment.start], handle: segment.tangentStart },
        { vertex: network.vertices[segment.end], handle: segment.tangentEnd }
      ]
      for (const { vertex, handle } of handles) {
        const point = expectDefined(vertex, 'vertex')
        const alongRadius = handle.x * (point.x - center.x) + handle.y * (point.y - center.y)
        expect(Math.hypot(handle.x, handle.y)).toBeCloseTo(4.97, 1)
        expect(alongRadius).toBeCloseTo(0, 1)
      }
    }
  })

  test('keeps a nearly closed relative arc when scaling rounds its end onto its start', () => {
    // -0.004 scales to -0.002, which rounds to 0 and would drop the arc.
    const network = scaledNetwork('M12 3a9 9 0 1 1 -0.004 0Z')

    expect(network.vertices).toEqual([
      { x: 6, y: 1.5 },
      { x: 10.5, y: 6 },
      { x: 6, y: 10.5 },
      { x: 1.5, y: 6 }
    ])
    expect(network.segments).toHaveLength(4)
    expect(span(network.vertices.map((vertex) => vertex.x))).toBe(9)
    expect(span(network.vertices.map((vertex) => vertex.y))).toBe(9)
  })
})

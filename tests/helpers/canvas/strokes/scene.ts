import { computeAllLayouts } from '@open-pencil/core/layout'
import type {
  Effect,
  GradientTransform,
  SceneGraph,
  SceneNode,
  Stroke,
  VectorNetwork
} from '@open-pencil/scene-graph'
import {
  DEFAULT_GRADIENT_TRANSFORM,
  IDENTITY_GRADIENT_TRANSFORM
} from '@open-pencil/scene-graph/gradient'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import { solid } from '../paints'

const ALIGNS = ['INSIDE', 'CENTER', 'OUTSIDE'] as const
const CORNERS = [
  { name: 'sharp', cornerRadius: 0, dashPattern: undefined },
  { name: 'rounded', cornerRadius: 24, dashPattern: undefined },
  { name: 'dashed', cornerRadius: 0, dashPattern: [20, 10] },
  { name: 'rounded dashed', cornerRadius: 24, dashPattern: [20, 10] }
]

/**
 * Translucent frames with sides of their own weights, one row per alignment, then a row with
 * every side at one weight: sharp, rounded, dashed, and rounded and dashed.
 */
export function createSideStrokesScene(graph: SceneGraph, pageId: string): void {
  for (const [row, align] of [...ALIGNS, 'CENTER' as const].entries()) {
    const even = row === ALIGNS.length
    for (const [column, corner] of CORNERS.entries()) {
      graph.createNode('FRAME', pageId, {
        name: `${even ? 'even' : align} ${corner.name}`,
        x: 60 + column * 200,
        y: 60 + row * 170,
        width: 140,
        height: 120,
        cornerRadius: corner.cornerRadius,
        fills: [],
        clipsContent: false,
        strokes: [
          {
            type: 'SOLID',
            color: { r: 0.23, g: 0.4, b: 0.95, a: 1 },
            opacity: 0.5,
            visible: true,
            weight: 8,
            align,
            dashPattern: corner.dashPattern
          }
        ],
        strokeWeight: 8,
        strokeAlign: align,
        independentStrokeWeights: !even,
        borderTopWeight: 8,
        borderRightWeight: 0,
        borderBottomWeight: 16,
        borderLeftWeight: 4
      })
    }
  }
}

/** Where `createOneSidedStrokesScene` puts its frames, and the sides each strokes. */
export const ONE_SIDED_FRAMES = [
  { name: 'bottom', x: 50, y: 100, width: 300, height: 120, radius: 0, sides: [0, 0, 1, 0] },
  { name: 'left', x: 450, y: 50, width: 300, height: 300, radius: 0, sides: [0, 0, 0, 1] },
  { name: 'rounded', x: 850, y: 100, width: 300, height: 120, radius: 12, sides: [0, 0, 1, 0] }
] as const

/**
 * Frames on a black backdrop with a white 1 px inside stroke on one side each, as cards and
 * dividers are drawn; the other sides have no weight and draw nothing.
 */
export function createOneSidedStrokesScene(graph: SceneGraph, pageId: string): void {
  const backdrop = graph.createNode('FRAME', pageId, {
    name: 'backdrop',
    width: 1200,
    height: 400,
    fills: [solid(0, 0, 0)]
  })
  for (const frame of ONE_SIDED_FRAMES) {
    const [top, right, bottom, left] = frame.sides
    graph.createNode('FRAME', backdrop.id, {
      name: frame.name,
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
      cornerRadius: frame.radius,
      fills: [],
      strokes: [
        {
          type: 'SOLID',
          color: { r: 1, g: 1, b: 1, a: 1 },
          opacity: 1,
          visible: true,
          weight: 1,
          align: 'INSIDE'
        }
      ],
      strokeWeight: 1,
      strokeAlign: 'INSIDE',
      independentStrokeWeights: true,
      borderTopWeight: top,
      borderRightWeight: right,
      borderBottomWeight: bottom,
      borderLeftWeight: left
    })
  }
}

/** A dashed rectangle, section, and component set side by side, each rounded and each sharp. */
export function createDashedContainersScene(graph: SceneGraph, pageId: string): void {
  const types = ['RECTANGLE', 'SECTION', 'COMPONENT_SET'] as const
  for (const [column, type] of types.entries()) {
    for (const [row, cornerRadius] of [0, 24].entries()) {
      graph.createNode(type, pageId, {
        name: `${type.toLowerCase()} ${cornerRadius ? 'rounded' : 'sharp'}`,
        x: 60 + column * 270,
        y: 80 + row * 300,
        width: 200,
        height: 200,
        cornerRadius,
        fills: [],
        strokes: [
          {
            type: 'SOLID',
            color: { r: 0.6, g: 0.2, b: 0.9, a: 1 },
            opacity: 1,
            visible: true,
            weight: 4,
            align: 'CENTER',
            dashPattern: [20, 10]
          }
        ],
        strokeWeight: 4,
        strokeAlign: 'CENTER'
      })
    }
  }
}

/**
 * Dashed rectangles with round and square dash ends, inside and outside round ends, round and
 * bevel joins, and smoothed corners with and without round ends.
 */
export function createDashEndsScene(graph: SceneGraph, pageId: string): void {
  const cases: Array<[string, Partial<SceneNode>]> = [
    ['round ends', { strokeCap: 'ROUND' }],
    ['square ends', { strokeCap: 'SQUARE' }],
    ['inside round ends', { strokeCap: 'ROUND', strokeAlign: 'INSIDE' }],
    ['outside round ends', { strokeCap: 'ROUND', strokeAlign: 'OUTSIDE' }],
    ['round join', { strokeJoin: 'ROUND' }],
    ['bevel join', { strokeJoin: 'BEVEL' }],
    ['smoothed', { cornerRadius: 25, cornerSmoothing: 0.6 }],
    ['smoothed round ends', { cornerRadius: 25, cornerSmoothing: 0.6, strokeCap: 'ROUND' }]
  ]
  for (const [index, [name, props]] of cases.entries()) {
    const align = props.strokeAlign ?? 'CENTER'
    graph.createNode('RECTANGLE', pageId, {
      name,
      x: 60 + (index % 4) * 200,
      y: 80 + Math.floor(index / 4) * 260,
      width: 150,
      height: 150,
      fills: [],
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0.6, g: 0.2, b: 0.9, a: 1 },
          opacity: 1,
          visible: true,
          weight: 8,
          align,
          dashPattern: [20, 10]
        }
      ],
      strokeWeight: 8,
      ...props,
      strokeAlign: align
    })
  }
}

const RED = { r: 1, g: 0, b: 0, a: 1 }
const BLUE = { r: 0, g: 0, b: 1, a: 1 }

function gradientStroke(gradientTransform: GradientTransform): Stroke {
  return {
    type: 'GRADIENT_LINEAR',
    color: RED,
    opacity: 1,
    visible: true,
    weight: 6,
    align: 'CENTER',
    gradientStops: [
      { position: 0, color: RED },
      { position: 1, color: BLUE }
    ],
    gradientTransform
  }
}

/**
 * A solid rectangle as a landmark, and three straight lines with a red to blue gradient stroke: a
 * horizontal one with no height, a vertical one with no width and Figma's default top to bottom
 * transform, and a rotated one. Each runs red at its start to blue at its end.
 */
export function createGradientLinesScene(graph: SceneGraph, pageId: string): void {
  graph.createNode('RECTANGLE', pageId, {
    name: 'landmark',
    x: 60,
    y: 60,
    width: 120,
    height: 80,
    fills: [solid(0.2, 0.7, 0.4)]
  })
  const lines: Array<[string, Partial<SceneNode>, GradientTransform]> = [
    ['horizontal', { x: 60, y: 200, width: 300, height: 0 }, IDENTITY_GRADIENT_TRANSFORM],
    ['vertical', { x: 460, y: 60, width: 0, height: 200 }, DEFAULT_GRADIENT_TRANSFORM],
    ['rotated', { x: 60, y: 280, width: 300, height: 0, rotation: 30 }, IDENTITY_GRADIENT_TRANSFORM]
  ]
  for (const [name, placement, transform] of lines) {
    graph.createNode('LINE', pageId, {
      name: `${name} line`,
      fills: [],
      strokes: [gradientStroke(transform)],
      strokeWeight: 6,
      ...placement
    })
  }
}

/**
 * Translucent squares drawn from their paths with a centred, an inside, and an outside stroke, as
 * a vector without a saved stroke outline draws, such as one drawn or resized on the canvas.
 */
export function createVectorStrokeAlignScene(graph: SceneGraph, pageId: string): void {
  const side = 80
  for (const [column, align] of (['CENTER', 'INSIDE', 'OUTSIDE'] as const).entries()) {
    graph.createNode('VECTOR', pageId, {
      name: align,
      x: 60 + column * 160,
      y: 60,
      width: side,
      height: side,
      vectorNetwork: squareNetwork(side),
      fills: [solid(0.86, 0.91, 0.98)],
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0.1, g: 0.1, b: 0.2, a: 1 },
          weight: 12,
          opacity: 0.6,
          visible: true,
          align,
          cap: 'NONE',
          join: 'MITER',
          dashPattern: []
        }
      ]
    })
  }
}

const ZERO = { x: 0, y: 0 }

/** A closed square from the origin to `side`, the path a vector saved before layout resized it. */
function squareNetwork(side: number): VectorNetwork {
  return {
    vertices: [
      { x: 0, y: 0 },
      { x: side, y: 0 },
      { x: side, y: side },
      { x: 0, y: side }
    ],
    segments: [0, 1, 2, 3].map((start) => ({
      start,
      end: (start + 1) % 4,
      tangentStart: ZERO,
      tangentEnd: ZERO
    })),
    regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] }]
  }
}

/** A closed rectangle from the origin, as saved fill geometry. The last byte closes the path. */
function rectBlob(width: number, height: number, x = 0, y = 0): Uint8Array {
  const corners: Array<[number, number]> = [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height]
  ]
  const blob = new Uint8Array(corners.length * 9 + 1)
  const view = new DataView(blob.buffer)
  corners.forEach(([cornerX, cornerY], index) => {
    blob[index * 9] = index === 0 ? 1 : 2
    view.setFloat32(index * 9 + 1, cornerX, true)
    view.setFloat32(index * 9 + 5, cornerY, true)
  })
  return blob
}

const SAVED_SIZE = { width: 80, height: 48 }
const SAVED_WEIGHT = 12

/**
 * The inside stroke ring a file saved for an 80×48 box. Drawn after the box grows, it would sit in
 * the top-left corner of the new box, as in #1982.
 */
const SAVED_OUTLINE = {
  windingRule: 'EVENODD' as const,
  commandsBlob: new Uint8Array([
    ...rectBlob(SAVED_SIZE.width, SAVED_SIZE.height),
    ...rectBlob(
      SAVED_SIZE.width - SAVED_WEIGHT * 2,
      SAVED_SIZE.height - SAVED_WEIGHT * 2,
      SAVED_WEIGHT,
      SAVED_WEIGHT
    )
  ])
}

function alignedStroke(align: Stroke['align'], weight: number): Stroke {
  return {
    type: 'SOLID',
    color: { r: 0.1, g: 0.1, b: 0.2, a: 1 },
    weight,
    opacity: 1,
    visible: true,
    align,
    cap: 'NONE',
    join: 'MITER',
    dashPattern: []
  }
}

/** Writes the size layout kept, the same way a layout pass publishes a resized box. */
/**
 * A transparent auto-layout frame named `name` at (`x`, `y`) that a layer placed in it fills, so
 * layout grows the layer to the frame's size less `padding`. Its name is the title the canvas
 * draws above it, which says what the snapshot shows.
 */
function layoutHolder(
  graph: SceneGraph,
  pageId: string,
  name: string,
  box: Rect,
  padding = 0
): string {
  return graph.createNode('FRAME', pageId, {
    name,
    ...box,
    fills: [],
    clipsContent: false,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    paddingTop: padding,
    paddingRight: padding,
    paddingBottom: padding,
    paddingLeft: padding
  }).id
}

const FILLS_HOLDER = { x: 0, y: 0, layoutGrow: 1, layoutAlignSelf: 'STRETCH' } as const

/**
 * The Badge component at the 80×48 its inside stroke was saved for, then a frame and an instance
 * of it with that saved outline, each grown by auto layout to 200×110, and a vector path at each
 * stroke alignment grown from 80×80 to 160×110. The stroke follows the new box: the saved outline
 * is dropped, and the vector path scales with the box.
 */
export function createResizedStrokeScene(graph: SceneGraph, pageId: string): void {
  const fill = solid(0.92, 0.25, 0.22)
  const stroke = alignedStroke('INSIDE', SAVED_WEIGHT)
  const saved = {
    ...SAVED_SIZE,
    fills: [fill],
    strokes: [stroke],
    strokeAlign: 'INSIDE' as const,
    strokeWeight: SAVED_WEIGHT,
    strokeGeometry: [SAVED_OUTLINE]
  }
  const badge = graph.createNode('COMPONENT', pageId, {
    name: 'Badge',
    x: 60,
    y: 60,
    ...saved
  })
  graph.createNode(
    'FRAME',
    layoutHolder(graph, pageId, 'Frame 80×48 → 200×110', {
      x: 220,
      y: 60,
      width: 200,
      height: 110
    }),
    { name: 'Frame', ...FILLS_HOLDER, ...saved }
  )
  const instance = graph.createInstance(
    badge.id,
    layoutHolder(graph, pageId, 'Instance 80×48 → 200×110', {
      x: 500,
      y: 60,
      width: 200,
      height: 110
    }),
    FILLS_HOLDER
  )
  if (!instance) throw new Error('Instance was not created')
  graph.updateNode(instance.id, { strokeGeometry: [SAVED_OUTLINE] })

  // The padding keeps an outside stroke inside its holder, clear of the next title.
  const padding = 16
  const vectorFill = solid(0.86, 0.91, 0.98)
  for (const [column, align] of (['INSIDE', 'CENTER', 'OUTSIDE'] as const).entries()) {
    const holder = layoutHolder(
      graph,
      pageId,
      `Vector ${align.toLowerCase()} 80×80 → 160×110`,
      { x: 60 + column * 240, y: 260, width: 160 + padding * 2, height: 110 + padding * 2 },
      padding
    )
    graph.createNode('VECTOR', holder, {
      name: align,
      ...FILLS_HOLDER,
      width: 80,
      height: 80,
      vectorNetwork: squareNetwork(80),
      fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: rectBlob(80, 80) }],
      strokeGeometry: [{ windingRule: 'NONZERO', commandsBlob: rectBlob(80, 80) }],
      fills: [vectorFill],
      strokes: [alignedStroke(align, 16)],
      strokeAlign: align,
      strokeWeight: 16
    })
  }
  computeAllLayouts(graph)
}

const REGION_SIDE = 80

function squareSegments(corners: number[]): VectorNetwork['segments'] {
  const corner = { x: 0, y: 0 }
  return corners.map((start, index) => ({
    start,
    end: corners[(index + 1) % corners.length],
    tangentStart: corner,
    tangentEnd: corner
  }))
}

/** Three regions on the same square's four segments. */
function stackedRegions(): VectorNetwork {
  const s = REGION_SIDE
  const loop = [0, 1, 2, 3]
  return {
    vertices: [
      { x: 0, y: 0 },
      { x: s, y: 0 },
      { x: s, y: s },
      { x: 0, y: s }
    ],
    segments: squareSegments(loop),
    regions: [0, 1, 2].map(() => ({ windingRule: 'NONZERO' as const, loops: [loop] }))
  }
}

/** Three 60px squares, 20px apart, each its own region. */
function overlappingSquares(): VectorNetwork {
  const vertices = [0, 20, 40].flatMap((offset) => [
    { x: offset, y: offset },
    { x: offset + 60, y: offset },
    { x: offset + 60, y: offset + 60 },
    { x: offset, y: offset + 60 }
  ])
  const segments = [0, 4, 8].flatMap((first) =>
    squareSegments([first, first + 1, first + 2, first + 3])
  )
  return {
    vertices,
    segments,
    regions: [0, 4, 8].map((first) => ({
      windingRule: 'NONZERO' as const,
      loops: [[first, first + 1, first + 2, first + 3]]
    }))
  }
}

/** A square cut by its diagonal into two regions that share it. */
function splitSquare(): VectorNetwork {
  const s = REGION_SIDE
  const corner = { x: 0, y: 0 }
  return {
    vertices: [
      { x: 0, y: 0 },
      { x: s, y: 0 },
      { x: s, y: s },
      { x: 0, y: s }
    ],
    segments: [
      ...squareSegments([0, 1, 2, 3]),
      { start: 0, end: 2, tangentStart: corner, tangentEnd: corner }
    ],
    regions: [
      { windingRule: 'NONZERO', loops: [[0, 1, 4]] },
      { windingRule: 'NONZERO', loops: [[4, 2, 3]] }
    ]
  }
}

/** Two squares overlapping by half, wound opposite ways, each its own region. */
function oppositeSquares(): VectorNetwork {
  const vertices = [0, 30].flatMap((offset) => [
    { x: offset, y: offset },
    { x: offset + 50, y: offset },
    { x: offset + 50, y: offset + 50 },
    { x: offset, y: offset + 50 }
  ])
  return {
    vertices,
    segments: [...squareSegments([0, 1, 2, 3]), ...squareSegments([7, 6, 5, 4])],
    regions: [
      { windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] },
      { windingRule: 'NONZERO', loops: [[4, 5, 6, 7]] }
    ]
  }
}

function regionStroke(align: Stroke['align']): Stroke {
  return {
    type: 'SOLID',
    color: { r: 0.1, g: 0.1, b: 0.2, a: 1 },
    weight: 8,
    opacity: 0.5,
    visible: true,
    align,
    cap: 'NONE',
    join: 'MITER',
    dashPattern: []
  }
}

function regionShadow(): Effect {
  return {
    type: 'DROP_SHADOW',
    radius: 0,
    spread: 0,
    offset: { x: 10, y: 10 },
    color: { r: 0, g: 0, b: 0, a: 0.5 },
    visible: true,
    blendMode: 'NORMAL',
    showShadowBehindNode: false
  }
}

/**
 * Vectors made of several fill regions, drawn as one shape as Figma draws them: three regions on
 * one square with an inside stroke and a drop shadow, three overlapping squares with a centred
 * stroke, a square split by its diagonal with an outside and an inside stroke, and two squares
 * wound opposite ways with a drop shadow; the pixels are checked in
 * packages/core/tests/canvas/strokes/regions.test.ts and shadows/shape.test.ts.
 */
export function createVectorRegionsScene(graph: SceneGraph, pageId: string): void {
  const layers: {
    name: string
    network: VectorNetwork
    stroke?: Stroke['align']
    shadow?: boolean
  }[] = [
    { name: 'Stacked regions', network: stackedRegions(), stroke: 'INSIDE', shadow: true },
    { name: 'Overlapping squares', network: overlappingSquares(), stroke: 'CENTER' },
    { name: 'Split square outside', network: splitSquare(), stroke: 'OUTSIDE' },
    { name: 'Split square inside', network: splitSquare(), stroke: 'INSIDE' },
    { name: 'Opposite squares', network: oppositeSquares(), shadow: true }
  ]
  for (const [index, { name, network, stroke, shadow }] of layers.entries()) {
    graph.createNode('VECTOR', pageId, {
      name,
      x: 60 + (index % 3) * 160,
      y: 60 + Math.floor(index / 3) * 160,
      width: REGION_SIDE,
      height: REGION_SIDE,
      vectorNetwork: network,
      fills: [solid(0.96, 0.35, 0.35)],
      strokes: stroke ? [regionStroke(stroke)] : [],
      effects: shadow ? [regionShadow()] : []
    })
  }
}

import type { SceneGraph } from '@open-pencil/scene-graph'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { solid } from '@open-pencil/test-support/paints'

/** Top, right, bottom, and left stroke weights, as a frame's border weights hold them. */
type Sides = readonly [number, number, number, number]

interface Placeholder extends Rect {
  name: string
  grey: number
}

interface StrokedFrame extends Rect {
  name: string
  radius: number
  sides: Sides
  /** Grey shapes standing in for a heading and a line of text, or a picture. */
  content: readonly Placeholder[]
}

interface Section {
  name: string
  x: number
  frames: readonly StrokedFrame[]
}

const SECTION_SIZE = { width: 360, height: 300 }
const TEXT_LINES: readonly Placeholder[] = [
  { name: 'Heading', x: 0, y: 40, width: 170, height: 18, grey: 0.85 },
  { name: 'Text', x: 0, y: 70, width: 240, height: 8, grey: 0.45 }
]

/**
 * A dark page section in three parts, as dividers and cards lay one out: rows split by a divider
 * under each, a column split from the one before it by a divider on its left, and a rounded card
 * with a border under it. Each divider is a white 1 px inside stroke on one side of a frame
 * whose other sides have no weight.
 */
const SECTIONS: readonly Section[] = [
  {
    name: 'Rows with a divider under each',
    x: 0,
    frames: [
      {
        name: 'Row 1',
        x: 30,
        y: 30,
        width: 300,
        height: 110,
        radius: 0,
        sides: [0, 0, 1, 0],
        content: TEXT_LINES
      },
      {
        name: 'Row 2',
        x: 30,
        y: 160,
        width: 300,
        height: 110,
        radius: 0,
        sides: [0, 0, 1, 0],
        content: TEXT_LINES
      }
    ]
  },
  {
    name: 'Column with a divider on its left',
    x: 420,
    frames: [
      {
        name: 'Column',
        x: 30,
        y: 30,
        width: 300,
        height: 240,
        radius: 0,
        sides: [0, 0, 0, 1],
        content: [{ name: 'Picture', x: 30, y: 20, width: 240, height: 160, grey: 0.3 }]
      }
    ]
  },
  {
    name: 'Rounded card with a border under it',
    x: 840,
    frames: [
      {
        name: 'Card',
        x: 30,
        y: 90,
        width: 300,
        height: 120,
        radius: 12,
        sides: [0, 0, 1, 0],
        content: TEXT_LINES
      }
    ]
  }
]

/** Each stroked frame of `createOneSidedStrokesScene` on the canvas, with its side weights. */
export function oneSidedFrames(): Array<Rect & { name: string; sides: Sides }> {
  return SECTIONS.flatMap((section) =>
    section.frames.map((frame) => ({
      name: frame.name,
      x: section.x + frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
      sides: frame.sides
    }))
  )
}

/** Draws the section of `SECTIONS`, its parts as top-level frames named for what they show. */
export function createOneSidedStrokesScene(graph: SceneGraph, pageId: string): void {
  for (const section of SECTIONS) {
    const parent = graph.createNode('FRAME', pageId, {
      name: section.name,
      x: section.x,
      y: 0,
      ...SECTION_SIZE,
      fills: [solid(0, 0, 0)]
    })
    for (const frame of section.frames) {
      const [top, right, bottom, left] = frame.sides
      const stroked = graph.createNode('FRAME', parent.id, {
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
      for (const { name, grey, ...box } of frame.content) {
        graph.createNode('RECTANGLE', stroked.id, {
          name,
          ...box,
          cornerRadius: 2,
          fills: [solid(grey, grey, grey)]
        })
      }
    }
  }
}

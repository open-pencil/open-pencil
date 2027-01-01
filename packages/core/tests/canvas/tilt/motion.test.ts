import { describe, expect, test } from 'bun:test'

import { testRenderer } from '#core-tests/canvas/helpers'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { animatedLayersAt, type KeyframeTrack } from '@open-pencil/scene-graph/motion'
import { NO_TURN, type FixedOrderTransform3d } from '@open-pencil/scene-graph/transform3d'
import { easingPreset } from '@open-pencil/scene-graph/variables'

const SIZE = 160
const ck = await getCanvasKit()
const renderer = testRenderer(ck, SIZE, SIZE)

const solid = (r: number, g: number, b: number) => [
  { type: 'SOLID' as const, color: { r, g, b, a: 1 }, opacity: 1, visible: true }
]
/** A track that goes from nothing to twice `value` in a second, so it is at `value` halfway. */
const through = (value: number, operation: KeyframeTrack['operation'] = 'SET'): KeyframeTrack => ({
  operation,
  keyframes: [0, 2 * value].map((each, time) => ({
    time,
    value: { type: 'FLOAT' as const, value: each },
    easing: easingPreset('LINEAR')
  }))
})
const turned = (turn: Partial<FixedOrderTransform3d>): Partial<SceneNode> => ({
  transform3d: { ...NO_TURN, backfaceVisible: true, visible: true, ...turn }
})
const scene = (perspective: number, preserve3d = false): Partial<SceneNode> => ({
  scene3d: { perspective, perspectiveOrigin: null, preserve3d, visible: true }
})

/** A frame with a layer in it holding a mark, which `frame`, `layer`, and `mark` change. */
interface Layers {
  frame?: Partial<SceneNode>
  layer?: Partial<SceneNode>
  mark?: Partial<SceneNode>
  sibling?: Partial<SceneNode>
}

/** The pixels of the layers as their timeline draws them halfway through. */
function drawn({ frame = {}, layer = {}, mark = {}, sibling }: Layers): Uint8Array {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  const box = { width: SIZE, height: SIZE, fills: solid(1, 1, 1) }
  const root = graph.createNode('FRAME', page.id, { ...box, clipsContent: false, ...frame })
  const card = graph.createNode('FRAME', root.id, {
    x: 40,
    y: 50,
    width: 80,
    height: 60,
    clipsContent: false,
    fills: solid(0, 0.3, 1),
    ...layer
  })
  graph.createNode('RECTANGLE', card.id, {
    x: 5,
    y: 5,
    width: 20,
    height: 20,
    fills: solid(1, 0, 0),
    ...mark
  })
  if (sibling) {
    const place = { x: 40, y: 50, width: 80, height: 60, fills: solid(0, 0.7, 0) }
    graph.createNode('RECTANGLE', root.id, { ...place, ...sibling })
  }
  const canvas = renderer.surface.getCanvas()
  canvas.clear(ck.WHITE)
  renderer.renderSceneToCanvas(canvas, graph, page.id, {
    playing: true,
    motion: animatedLayersAt(graph, root.id, 0.5)
  })
  renderer.surface.flush()
  const info = { ...renderer.surface.imageInfo(), colorType: ck.ColorType.RGBA_8888 }
  const pixels = canvas.readPixels(0, 0, info)
  if (!(pixels instanceof Uint8Array)) throw new Error('The canvas could not be read')
  return pixels
}

/** How many pixels of two pictures differ by more than rounding. */
function differing(one: Uint8Array, other: Uint8Array): number {
  let count = 0
  for (let at = 0; at < one.length; at += 4)
    if ([0, 1, 2].some((channel) => Math.abs(one[at + channel] - other[at + channel]) > 2)) count++
  return count
}

describe('a timeline draws a turn in space as the layer turned at rest', () => {
  const cases: Record<string, { moving: Layers; rest: Layers }> = {
    'each axis and the depth': {
      moving: {
        frame: scene(300),
        layer: {
          keyframeTracks: {
            'motion/rotationX': through(25),
            'motion/rotationY': through(-35),
            'motion/rotationZ': through(15),
            'motion/translationZ': through(20)
          }
        }
      },
      rest: {
        frame: scene(300),
        layer: turned({ rotateX: 25, rotateY: -35, rotateZ: 15, translateZ: 20 })
      }
    },
    'the perspective of the frame': {
      moving: {
        frame: { ...scene(900), keyframeTracks: { 'motion/perspective': through(200) } },
        layer: turned({ rotateY: 50 })
      },
      rest: { frame: scene(200), layer: turned({ rotateY: 50 }) }
    },
    'layers that cross in a shared space': {
      moving: {
        frame: scene(300, true),
        layer: { keyframeTracks: { 'motion/rotationY': through(40) } },
        sibling: turned({ rotateY: -40 })
      },
      rest: {
        frame: scene(300, true),
        layer: turned({ rotateY: 40 }),
        sibling: turned({ rotateY: -40 })
      }
    },
    'a layer moved past the plane it lies in, which another cuts': {
      moving: {
        frame: scene(300, true),
        layer: turned({ rotateY: 40 }),
        mark: { keyframeTracks: { 'motion/translationX': through(70, 'OFFSET') } },
        sibling: turned({ rotateY: -40 })
      },
      rest: {
        frame: scene(300, true),
        layer: turned({ rotateY: 40 }),
        mark: { x: 75 },
        sibling: turned({ rotateY: -40 })
      }
    }
  }

  test.each(Object.entries(cases))('%s', (_, { moving, rest }) => {
    const still = drawn(rest)
    expect(differing(drawn(moving), still)).toBe(0)
    // The turn shows at all, so the pictures do not agree on a flat layer.
    expect(differing(still, drawn({}))).toBeGreaterThan(500)
  })
})

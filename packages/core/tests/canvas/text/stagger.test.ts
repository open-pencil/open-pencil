import { afterAll, expect, test } from 'bun:test'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph } from '@open-pencil/scene-graph'
import { animatedLayersAt, type MotionPreset } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

const WIDTH = 160
const HEIGHT = 100
const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(WIDTH, HEIGHT), 'surface'))
await renderer.loadFonts()
afterAll(() => renderer.destroy())

/** Two black H's 60 px apart, at y 50, staggered in from 40 px above, linearly, over 0.5 s. */
function scene(settings: MotionPreset['settings'] = {}, masked = false) {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  // Masked, the text is the mask of a black frame-wide square, which shows only through it.
  const parent = masked
    ? graph.createNode('FRAME', page.id, { width: WIDTH, height: HEIGHT, fills: [] }).id
    : page.id
  const text = graph.createNode('TEXT', parent, {
    ...(masked && { isMask: true }),
    x: 20,
    y: 50,
    width: 120,
    height: 30,
    text: 'HH',
    fontFamily: 'Inter',
    fontSize: 24,
    letterSpacing: { value: 40, unit: 'PIXELS' },
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    motionPresets: [
      {
        kind: 'text_stagger',
        settings: { easing: easingPreset('LINEAR'), ...settings },
        offset: 0
      }
    ]
  })
  if (masked)
    graph.createNode('RECTANGLE', parent, {
      width: WIDTH,
      height: HEIGHT,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
  return { graph, pageId: page.id, textId: masked ? parent : text.id }
}

/** Each half of the frame's ink, as how dark it is in all and the middle of its rows. */
function inkAt(settings: MotionPreset['settings'], time: number | null, masked = false) {
  const { graph, pageId, textId } = scene(settings, masked)
  const canvas = renderer.surface.getCanvas()
  canvas.clear(ck.WHITE)
  renderer.renderSceneToCanvas(canvas, graph, pageId, {
    playing: true,
    ...(time !== null && { motion: animatedLayersAt(graph, textId, time) })
  })
  renderer.surface.flush()
  const image = renderer.surface.makeImageSnapshot()
  try {
    const pixels = expectDefined(
      image.readPixels(0, 0, {
        width: WIDTH,
        height: HEIGHT,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      }),
      'pixels'
    )
    return [
      [0, 70],
      [70, WIDTH]
    ].map(([from, to]) => {
      let mass = 0
      let rows = 0
      for (let y = 0; y < HEIGHT; y++)
        for (let x = from; x < to; x++) {
          const dark = 255 - pixels[(y * WIDTH + x) * 4]
          mass += dark
          rows += dark * y
        }
      return { mass, y: mass ? rows / mass : Number.NaN }
    })
  } finally {
    image.delete()
  }
}

const still = inkAt({}, null)

test('a text stagger moves each character in its turn, the next starting halfway through', () => {
  // Two characters overlapping by half play a third of a second each, the second from 1/6 s.
  const [first, second] = inkAt({}, 1 / 6)
  expect(first.y - still[0].y).toBeCloseTo(-20, 0)
  expect(second.y - still[1].y).toBeCloseTo(-40, 0)
  const [, later] = inkAt({}, 1 / 3)
  expect(later.y - still[1].y).toBeCloseTo(-20, 0)
})

test('a text stagger that has played draws the text as it stands', () => {
  const ended = inkAt({}, 1)
  expect(ended[0]).toEqual(still[0])
  expect(ended[1]).toEqual(still[1])
})

test('a text stagger fades each character in its turn', () => {
  const [first, second] = inkAt({ positionEnabled: false, opacityEnabled: true }, 1 / 6)
  expect(first.y).toBeCloseTo(still[0].y, 1)
  expect(first.mass / still[0].mass).toBeCloseTo(0.5, 1)
  expect(second.mass).toBe(0)
})

test('a clipped text stagger shows each character only where it rests', () => {
  // Moved wholly above its line, a character is hidden; halfway it shows its lower half.
  const [first, second] = inkAt({ clipContent: true }, 1 / 6)
  expect(second.mass).toBe(0)
  expect(first.mass).toBeGreaterThan(0)
  expect(first.mass).toBeLessThan(still[0].mass * 0.75)
})

test('a staggered text mask reveals what it masks where its pieces move', () => {
  const [first, second] = inkAt({}, 1 / 6, true)
  expect(first.y - still[0].y).toBeCloseTo(-20, 0)
  expect(second.y - still[1].y).toBeCloseTo(-40, 0)
})

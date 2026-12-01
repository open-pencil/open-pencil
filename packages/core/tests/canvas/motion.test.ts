import { afterAll, expect, test } from 'bun:test'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph } from '@open-pencil/scene-graph'
import { animatedLayersAt } from '@open-pencil/scene-graph/motion'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

const SIZE = 64
const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(SIZE, SIZE), 'surface'))
afterAll(() => renderer.destroy())

const graph = new SceneGraph()
const page = expectDefined(graph.getPages()[0], 'page')
/** A square with a shadow, so its drawing is recorded once, that turns from black to red in 1 s. */
const { id } = graph.createNode('RECTANGLE', page.id, {
  x: 8,
  y: 8,
  width: 24,
  height: 24,
  fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
  effects: [
    {
      type: 'DROP_SHADOW',
      color: { r: 0, g: 0, b: 0, a: 0.25 },
      offset: { x: 0, y: 2 },
      radius: 2,
      spread: 0,
      visible: true
    }
  ],
  keyframeTracks: {
    'fills/0/color': {
      operation: 'SET',
      keyframes: [
        {
          time: 0,
          value: { type: 'COLOR', value: { r: 0, g: 0, b: 0, a: 1 } },
          easing: easingPreset('LINEAR')
        },
        {
          time: 1,
          value: { type: 'COLOR', value: { r: 1, g: 0, b: 0, a: 1 } },
          easing: easingPreset('LINEAR')
        }
      ]
    }
  }
})

/** The colour at a pixel as a playing timeline under `rootId` draws it `time` seconds in. */
function pixelAt(scene: SceneGraph, rootId: string, time: number, point: Vector): number[] {
  const pageId = expectDefined(scene.getPages()[0], 'page').id
  const canvas = renderer.surface.getCanvas()
  canvas.clear(ck.WHITE)
  renderer.renderSceneToCanvas(canvas, scene, pageId, {
    playing: true,
    motion: animatedLayersAt(scene, rootId, time)
  })
  renderer.surface.flush()
  const image = renderer.surface.makeImageSnapshot()
  try {
    const pixel = image.readPixels(point.x, point.y, {
      width: 1,
      height: 1,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB
    })
    return Array.from(expectDefined(pixel, 'pixel').subarray(0, 3))
  } finally {
    image.delete()
  }
}

/** The colour at the square's middle as a playing timeline draws it `time` seconds in. */
const colorAt = (time: number) => pixelAt(graph, id, time, { x: 20, y: 20 })

const RED = [
  { type: 'SOLID' as const, color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
]
const linear = easingPreset('LINEAR')
const float = (time: number, value: number) => ({
  time,
  value: { type: 'FLOAT' as const, value },
  easing: linear
})

test('a layer a mask covers is drawn where its timeline moves it, past where it is stored', () => {
  const scene = new SceneGraph()
  const pageId = expectDefined(scene.getPages()[0], 'page').id
  const group = scene.createNode('FRAME', pageId, { x: 0, y: 0, width: 64, height: 64, fills: [] })
  scene.createNode('RECTANGLE', group.id, {
    x: 0,
    y: 0,
    width: 48,
    height: 48,
    fills: RED,
    isMask: true
  })
  // Stored at x 0–16, the masked square moves to x 24–40, still inside the mask.
  scene.createNode('RECTANGLE', group.id, {
    x: 0,
    y: 0,
    width: 16,
    height: 16,
    fills: RED,
    keyframeTracks: {
      'motion/translationX': { operation: 'SET', keyframes: [float(0, 24), float(1, 24)] }
    }
  })
  expect(pixelAt(scene, group.id, 0, { x: 32, y: 8 })).toEqual([255, 0, 0])
})

test('a layer a timeline animates is drawn as each moment has it, not as it was recorded', () => {
  expect(colorAt(0)).toEqual([0, 0, 0])
  expect(colorAt(1)).toEqual([255, 0, 0])
  expect(colorAt(0)).toEqual([0, 0, 0])
})

import { afterAll, expect, test } from 'bun:test'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph } from '@open-pencil/scene-graph'
import { animatedLayersAt } from '@open-pencil/scene-graph/motion'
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

/** The colour at the square's middle as a playing timeline draws it `time` seconds in. */
function colorAt(time: number): number[] {
  const canvas = renderer.surface.getCanvas()
  canvas.clear(ck.WHITE)
  renderer.renderSceneToCanvas(canvas, graph, page.id, {
    playing: true,
    motion: animatedLayersAt(graph, id, time)
  })
  renderer.surface.flush()
  const image = renderer.surface.makeImageSnapshot()
  try {
    const pixel = image.readPixels(20, 20, {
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

test('a layer a timeline animates is drawn as each moment has it, not as it was recorded', () => {
  expect(colorAt(0)).toEqual([0, 0, 0])
  expect(colorAt(1)).toEqual([255, 0, 0])
  expect(colorAt(0)).toEqual([0, 0, 0])
})

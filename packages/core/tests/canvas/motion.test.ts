import { afterAll, describe, expect, test } from 'bun:test'

import { omit, pick } from 'es-toolkit/object'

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

describe('a trimmed stroke', () => {
  const lineGraph = new SceneGraph()
  const linePage = expectDefined(lineGraph.getPages()[0], 'page')
  /** A 40 px vector line across the canvas, stroked 8 px black. */
  const line = lineGraph.createNode('VECTOR', linePage.id, {
    x: 12,
    y: 30,
    width: 40,
    height: 0,
    vectorNetwork: {
      vertices: [
        { x: 0, y: 0 },
        { x: 40, y: 0 }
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
        weight: 8,
        align: 'CENTER'
      }
    ],
    strokeWeight: 8
  })

  /** Which of the line's quarters a stroke trimmed from `start` to `end` draws. */
  function quarters(start: number, end: number): boolean[] {
    const canvas = renderer.surface.getCanvas()
    canvas.clear(ck.WHITE)
    renderer.renderSceneToCanvas(canvas, lineGraph, linePage.id, {
      playing: true,
      motion: new Map([
        [
          line.id,
          {
            fields: {},
            transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 },
            trim: { start, end }
          }
        ]
      ])
    })
    renderer.surface.flush()
    const image = renderer.surface.makeImageSnapshot()
    try {
      return [17, 27, 37, 47].map((x) => {
        const pixel = image.readPixels(x, 30, {
          width: 1,
          height: 1,
          colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul,
          colorSpace: ck.ColorSpace.SRGB
        })
        return expectDefined(pixel, 'pixel')[0] < 128
      })
    } finally {
      image.delete()
    }
  }

  test('draws the part between its start and end of the path’s length', () => {
    expect(quarters(0, 0.5)).toEqual([true, true, false, false])
    expect(quarters(0.25, 1)).toEqual([false, true, true, true])
    expect(quarters(0, 1)).toEqual([true, true, true, true])
    expect(quarters(0.5, 0.5)).toEqual([false, false, false, false])
  })

  test('wraps round the path’s ends once its start passes its end', () => {
    expect(quarters(0.75, 0.25)).toEqual([true, false, false, true])
  })

  test('keeps the round caps a line takes from its layer', () => {
    const capGraph = new SceneGraph()
    const capPage = expectDefined(capGraph.getPages()[0], 'page')
    const rounded = capGraph.createNode('LINE', capPage.id, {
      ...pick(line, ['x', 'y', 'width', 'height', 'strokes', 'strokeWeight'])
    })
    const canvas = renderer.surface.getCanvas()
    canvas.clear(ck.WHITE)
    // Trimmed to start a quarter in, at x 22, the round cap reaches 4 px back past it.
    renderer.renderSceneToCanvas(canvas, capGraph, capPage.id, {
      playing: true,
      motion: new Map([
        [
          rounded.id,
          {
            // The graph gives every stroke a cap; a stroke drawn as a moment has it may have none,
            // and then takes its layer's, as a line's untrimmed stroke does.
            fields: {
              strokeCap: 'ROUND',
              strokes: line.strokes.map((stroke) => omit(stroke, ['cap', 'join']))
            },
            transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 },
            trim: { start: 0.25, end: 1 }
          }
        ]
      ])
    })
    renderer.surface.flush()
    const image = renderer.surface.makeImageSnapshot()
    try {
      const pixel = image.readPixels(20, 30, {
        width: 1,
        height: 1,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      })
      expect(expectDefined(pixel, 'pixel')[0]).toBeLessThan(128)
    } finally {
      image.delete()
    }
  })

  test('keeps its arrowheads while its trim keeps the whole path', () => {
    const arrowGraph = new SceneGraph()
    const arrowPage = expectDefined(arrowGraph.getPages()[0], 'page')
    const arrow = arrowGraph.createNode('VECTOR', arrowPage.id, {
      ...pick(line, ['x', 'y', 'width', 'height', 'vectorNetwork', 'strokeWeight']),
      strokes: line.strokes.map((stroke) => ({ ...stroke, weight: 2, cap: 'ARROW_LINES' as const }))
    })
    /** How many pixels the arrow darkens, trimmed to the whole path or not trimmed. */
    const dark = (trimmed: boolean) => {
      const canvas = renderer.surface.getCanvas()
      canvas.clear(ck.WHITE)
      renderer.renderSceneToCanvas(canvas, arrowGraph, arrowPage.id, {
        playing: true,
        ...(trimmed && {
          motion: new Map([
            [
              arrow.id,
              {
                fields: {},
                transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 },
                trim: { start: 0, end: 1 }
              }
            ]
          ])
        })
      })
      renderer.surface.flush()
      const image = renderer.surface.makeImageSnapshot()
      try {
        const pixels = expectDefined(
          image.readPixels(0, 0, {
            width: SIZE,
            height: SIZE,
            colorType: ck.ColorType.RGBA_8888,
            alphaType: ck.AlphaType.Unpremul,
            colorSpace: ck.ColorSpace.SRGB
          }),
          'pixels'
        )
        let count = 0
        for (let i = 0; i < SIZE * SIZE; i++) if (pixels[i * 4] < 128) count++
        return count
      } finally {
        image.delete()
      }
    }
    expect(dark(true)).toBe(dark(false))
  })
})

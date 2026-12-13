import { describe, expect, test } from 'bun:test'

import { SLIDE_ANIMATION } from '#core-tests/helpers/lottie'
import { strToU8 } from 'fflate'
import pixelmatch from 'pixelmatch'

import type { CanvasKit } from '@open-pencil/canvaskit'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import {
  createLottiePaint,
  withLottiePaints,
  type LottiePaint
} from '@open-pencil/scene-graph/lottie'
import { expectDefined } from '@open-pencil/test-support/assert'

import { renderNodesToPixels, withHeadlessExport } from '#core/io/formats/raster'

const SIZE = { w: SLIDE_ANIMATION.w, h: SLIDE_ANIMATION.h }
const SLIDE = SLIDE_ANIMATION

/** A frame with a white background and a layer the box's size that plays `SLIDE`. */
function framedSlide(settings: Partial<LottiePaint> = {}) {
  const graph = new SceneGraph()
  const bytes = strToU8(JSON.stringify(SLIDE))
  const source = computeImageHash(bytes)
  graph.images.set(source, bytes)
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    ...SIZE,
    width: SIZE.w,
    height: SIZE.h,
    fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }],
    timeline: { duration: 1, autoplay: true, loop: false, muted: false }
  })
  const { paint, lottie } = createLottiePaint({
    source,
    width: SIZE.w,
    height: SIZE.h,
    frameRate: SLIDE.fr,
    inPoint: SLIDE.ip,
    outPoint: SLIDE.op,
    ...settings
  })
  const layer: SceneNode = graph.createNode('RECTANGLE', frame.id, {
    width: SIZE.w,
    height: SIZE.h,
    fills: [paint]
  })
  graph.updateNode(layer.id, { pluginData: withLottiePaints(layer, [paint], [lottie]) })
  return { graph, frame }
}

/** Skottie's own frame of `SLIDE` over white, unpremultiplied RGBA. */
function skottieFrame(ck: CanvasKit, frame: number): Uint8Array {
  const player = ck.MakeManagedAnimation(JSON.stringify(SLIDE))
  try {
    const surface = expectDefined(ck.MakeSurface(SIZE.w, SIZE.h), 'surface')
    try {
      const canvas = surface.getCanvas()
      canvas.clear(ck.WHITE)
      player.seekFrame(frame)
      player.render(canvas, ck.LTRBRect(0, 0, SIZE.w, SIZE.h))
      const image = surface.makeImageSnapshot()
      try {
        const pixels = image.readPixels(0, 0, {
          width: SIZE.w,
          height: SIZE.h,
          colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul,
          colorSpace: ck.ColorSpace.SRGB
        })
        return expectDefined(pixels, 'pixels') as Uint8Array
      } finally {
        image.delete()
      }
    } finally {
      surface.dispose()
    }
  } finally {
    player.delete()
  }
}

/** Where the red square's left edge is along the box's middle row. */
function squareLeft(pixels: Uint8Array): number {
  const row = Math.floor(SIZE.h / 2)
  for (let x = 0; x < SIZE.w; x++) {
    const at = (row * SIZE.w + x) * 4
    if (pixels[at] > 200 && pixels[at + 1] < 80) return x
  }
  return -1
}

/** The canvas's frame at each of `times` beside the one Skottie draws for `frames`. */
async function drawn(graph: SceneGraph, frameId: string, times: number[], frames: number[]) {
  const pageId = graph.getPages()[0].id
  return withHeadlessExport(async (renderer, ck) =>
    times.map((time, index) => ({
      ours: expectDefined(
        renderNodesToPixels(ck, renderer, graph, pageId, [frameId], { scale: 1, time }),
        'canvas pixels'
      ).data,
      skottie: skottieFrame(ck, frames[index])
    }))
  )
}

const differ = (a: Uint8Array, b: Uint8Array) =>
  pixelmatch(a, b, undefined, SIZE.w, SIZE.h, { threshold: 0.1 }) / (SIZE.w * SIZE.h)

describe('a Lottie fill', () => {
  test('plays its animation at the moment of its frame’s timeline', async () => {
    const { graph, frame } = framedSlide()
    const frames = await drawn(graph, frame.id, [0, 0.5, 0.9], [0, 30, 54])
    for (const { ours, skottie } of frames) expect(differ(ours, skottie)).toBeLessThan(0.001)
    expect(frames.map(({ ours }) => squareLeft(ours))).toEqual([0, 40, 72])
  })

  test('starts late, plays at its speed, and holds its last frame when it plays once', async () => {
    const { graph, frame } = framedSlide({ start: 0.25, speed: 2, loop: false })
    const frames = await drawn(graph, frame.id, [0.1, 0.5, 0.9], [0, 30, 59])
    for (const { ours, skottie } of frames) expect(differ(ours, skottie)).toBeLessThan(0.001)
  })
})

import { beforeAll, describe, expect, test } from 'bun:test'

import {
  createGridScene,
  renderFramesWhile,
  renderUntilSettled,
  steppedClock
} from '#core-tests/canvas/renderer/tiles/helpers'
import { surfacePixels } from '#core-tests/helpers/pixels'

import type { Surface } from '@open-pencil/canvaskit'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { solid } from '@open-pencil/test-support/paints'

import { TiledSceneController } from '#core/canvas/renderer/tiles'

let ck: Awaited<ReturnType<typeof getCanvasKit>>

beforeAll(async () => {
  ck = await getCanvasKit()
})

describe('a large change, as an agent places one', () => {
  /** Whether the pixel is the red of the placed layer. */
  const isRed = ([r = 0, g = 0, b = 0]: number[]) => r > 200 && g < 60 && b < 60

  /** How many of `points` show the placed layer: none before it shows, all once it does. */
  function redCount(surface: Surface, points: [number, number][]) {
    const image = surfacePixels(ck, surface)
    return points.filter(([x, y]) => isRed(image.at(x, y))).length
  }

  /** How many of `points` show the bare page; the layers in these tests are never white. */
  function whiteCount(surface: Surface, points: [number, number][]) {
    const image = surfacePixels(ck, surface)
    return points.filter(([x, y]) => (image.at(x, y)[1] ?? 0) > 200).length
  }

  test('appears in one frame, never tile by tile', () => {
    const { graph, surface, renderer, pageId } = createGridScene(ck)
    const clock = steppedClock()
    const controller = new TiledSceneController({ now: clock.now })
    try {
      renderFramesWhile(controller, { renderer, graph }, 12, () => true)
      // Over all six visible tiles of 512, which now render one a frame.
      const layer = graph.createNode('RECTANGLE', pageId, {
        x: 40,
        y: 40,
        width: 1200,
        height: 720,
        fills: [solid(1, 0, 0)]
      })
      controller.invalidateStructure(layer.id, pageId)
      clock.step = 10
      const points: [number, number][] = [
        [256, 256],
        [768, 256],
        [1152, 256],
        [256, 656],
        [768, 656],
        [1152, 656]
      ]
      const counts: number[] = []
      for (let frame = 0; frame < 30 && counts.at(-1) !== points.length; frame++) {
        // The page colour under the tiles, as the renderer paints it before them.
        surface.getCanvas().clear(ck.WHITE)
        controller.renderFrame(renderer, surface.getCanvas(), graph, 2, 0)
        counts.push(redCount(surface, points))
      }
      expect(counts.at(-1)).toBe(points.length)
      expect(counts.filter((count) => count !== 0 && count !== points.length)).toEqual([])
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test('shows through no stand-in from before it while the view zooms out over it', () => {
    const { graph, surface, renderer, pageId } = createGridScene(ck)
    // A clock that never moves keeps the change recent, so the background stages wait for it.
    const clock = steppedClock()
    const controller = new TiledSceneController({ now: clock.now })
    try {
      renderFramesWhile(controller, { renderer, graph }, 30, () => true)
      // Right of the settled viewport, where only the backdrop drawn before it stands in.
      const layer = graph.createNode('RECTANGLE', pageId, {
        x: 1400,
        y: 100,
        width: 900,
        height: 800,
        fills: [solid(1, 0, 0)]
      })
      controller.invalidateStructure(layer.id, pageId)
      controller.renderFrame(renderer, surface.getCanvas(), graph, 2, 0)

      clock.step = 10
      renderer.zoom = 0.5
      renderer.navigationPhase = 'zoom'
      const points: [number, number][] = [
        [720, 70],
        [1130, 70],
        [720, 430],
        [1130, 430]
      ]
      const counts: number[] = []
      for (let frame = 0; frame < 30 && counts.at(-1) !== points.length; frame++) {
        // A few frames of the gesture, then the view rests.
        if (frame === 3) renderer.navigationPhase = 'idle'
        surface.getCanvas().clear(ck.WHITE)
        controller.renderFrame(renderer, surface.getCanvas(), graph, 2, 1)
        counts.push(redCount(surface, points))
      }
      expect(counts.at(-1)).toBe(points.length)
      expect(counts.filter((count) => count !== 0 && count !== points.length)).toEqual([])
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test('appears whole while the view glides to it, as it follows an agent', () => {
    const { graph, surface, renderer, pageId } = createGridScene(ck)
    const clock = steppedClock()
    const controller = new TiledSceneController({ now: clock.now })
    try {
      renderFramesWhile(controller, { renderer, graph }, 12, () => true)
      const layer = graph.createNode('RECTANGLE', pageId, {
        x: 40,
        y: 40,
        width: 1200,
        height: 720,
        fills: [solid(1, 0, 0)]
      })
      controller.invalidateStructure(layer.id, pageId)
      // A few milliseconds a reading: frames as long as real ones, within how long a change holds.
      clock.step = 2
      // Inside the layer at every zoom the glide passes through.
      const points: [number, number][] = [
        [200, 200],
        [600, 200],
        [900, 200],
        [200, 550],
        [600, 550],
        [900, 550]
      ]
      const counts: number[] = []
      for (let frame = 0; frame < 60 && counts.at(-1) !== points.length; frame++) {
        // The follow camera moves the view a little each frame without a gesture.
        renderer.zoom = Math.max(0.85, 1 - frame * 0.01)
        surface.getCanvas().clear(ck.WHITE)
        controller.renderFrame(renderer, surface.getCanvas(), graph, 2, 0)
        counts.push(redCount(surface, points))
      }
      expect(counts.at(-1)).toBe(points.length)
      expect(counts.filter((count) => count !== 0 && count !== points.length)).toEqual([])
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test('leaves no hole where the view pans to while it is being drawn', () => {
    const { graph, surface, renderer, pageId } = createGridScene(ck)
    const clock = steppedClock()
    const controller = new TiledSceneController({ now: clock.now })
    try {
      // Three viewports wide, so the pan stays over it and reaches tiles never drawn before.
      const layer = graph.createNode('RECTANGLE', pageId, {
        width: 3840,
        height: 800,
        fills: [solid(0, 0, 1)]
      })
      // Settled, so the copy of the whole page stands in where the pan arrives first.
      renderUntilSettled(controller, { renderer, graph })
      graph.updateNode(layer.id, { fills: [solid(1, 0, 0)] })
      controller.invalidateNode(layer.id, graph)
      // A few milliseconds a reading, so the whole pan falls within how long a change holds.
      clock.step = 2
      renderer.navigationPhase = 'pan'
      const points: [number, number][] = [
        [100, 256],
        [640, 256],
        [1180, 256],
        [100, 700],
        [640, 700],
        [1180, 700]
      ]
      const holes: number[] = []
      // Fast enough to pass the overscan before the change is drawn, and it stops on the layer.
      for (let frame = 1; frame <= 12; frame++) {
        renderer.panX = -frame * 200
        surface.getCanvas().clear(ck.WHITE)
        controller.renderFrame(renderer, surface.getCanvas(), graph, 2, frame)
        // The layer is blue before the change and red after it; the page under it is white.
        if (whiteCount(surface, points) > 0) holes.push(frame)
      }
      expect(holes).toEqual([])
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test('a second change holds the page with the first one, edges included', () => {
    const { graph, surface, renderer, pageId } = createGridScene(ck)
    const clock = steppedClock()
    const controller = new TiledSceneController({ now: clock.now })
    const isRed = ([r = 0, g = 0, b = 0]: number[]) => r > 200 && g < 60 && b < 60
    const frame = (generation: number) => {
      surface.getCanvas().clear(ck.WHITE)
      controller.renderFrame(renderer, surface.getCanvas(), graph, generation, 0)
    }
    try {
      renderFramesWhile(controller, { renderer, graph }, 12, () => true)
      // Past the viewport's right and bottom edges, so the edge tiles show only part of it.
      const first = graph.createNode('RECTANGLE', pageId, {
        x: 0,
        y: 0,
        width: 2000,
        height: 1200,
        fills: [solid(1, 0, 0)]
      })
      controller.invalidateStructure(first.id, pageId)
      for (let index = 0; index < 30 && !isRed(surfacePixels(ck, surface).at(1200, 700)); index++)
        frame(2)
      expect(isRed(surfacePixels(ck, surface).at(1200, 700))).toBe(true)

      const second = graph.createNode('RECTANGLE', pageId, {
        x: 300,
        y: 200,
        width: 700,
        height: 400,
        fills: [solid(0, 1, 0)]
      })
      controller.invalidateStructure(second.id, pageId)
      clock.step = 2
      for (let index = 0; index < 30; index++) {
        frame(3)
        // Held or shown, the edge keeps the first change, which the view already showed.
        expect(isRed(surfacePixels(ck, surface).at(1200, 700))).toBe(true)
      }
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })
})

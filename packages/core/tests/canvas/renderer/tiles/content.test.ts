import { beforeAll, describe, expect, mock, spyOn, test } from 'bun:test'

import { testRenderer } from '#core-tests/canvas/helpers'
import {
  createGridScene,
  idleRenderer,
  isPending,
  renderFramesWhile,
  renderUntilSettled,
  steppedClock,
  stillController
} from '#core-tests/canvas/renderer/tiles/helpers'
import { surfacePixels } from '#core-tests/helpers/pixels'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { solid } from '@open-pencil/test-support/paints'

import type { SkiaRenderer } from '#core/canvas'
import type { ImagePreview, ImagePreviewDecoder } from '#core/canvas/images/previews'
import { TiledSceneController } from '#core/canvas/renderer/tiles'

let ck: Awaited<ReturnType<typeof getCanvasKit>>

beforeAll(async () => {
  ck = await getCanvasKit()
})

describe('tile page content changes', () => {
  function encodedSquare(r: number, g: number, b: number): Uint8Array {
    const surface = expectDefined(ck.MakeSurface(8, 8), 'image surface')
    surface.getCanvas().clear(ck.Color4f(r, g, b, 1))
    surface.flush()
    const image = surface.makeImageSnapshot()
    const bytes = expectDefined(image.encodeToBytes(ck.ImageFormat.PNG, 100), 'image PNG')
    image.delete()
    surface.delete()
    return bytes
  }

  function movedImageScene(move: string) {
    const { graph, surface, renderer, pageId } = createGridScene(ck)
    const hash = 'moved-red-square'
    graph.images.set(hash, encodedSquare(1, 0, 0))
    const reparent = move === 'parent' || move === 'batched-parent'
    const batched = move === 'batched-parent'
    const left = reparent
      ? graph.createNode('FRAME', pageId, {
          x: 0,
          y: 400,
          width: batched ? 2700 : 300,
          height: 250
        })
      : null
    const right = reparent
      ? graph.createNode('FRAME', pageId, {
          x: 1600,
          y: 400,
          width: batched ? 2700 : 300,
          height: 250
        })
      : null
    const blurred =
      move === 'blurred-parent'
        ? graph.createNode('FRAME', pageId, {
            x: 0,
            y: 0,
            width: 2050,
            height: 750,
            fills: [],
            effects: [
              {
                type: 'LAYER_BLUR',
                visible: true,
                radius: 2,
                offset: { x: 0, y: 0 },
                color: { r: 0, g: 0, b: 0, a: 0.5 },
                spread: 0
              }
            ]
          })
        : null
    const other =
      batched && left
        ? graph.createNode('RECTANGLE', left.id, {
            x: 2400,
            y: 60,
            width: 40,
            height: 40,
            fills: [solid(0, 1, 0)]
          })
        : null
    const layer = graph.createNode('RECTANGLE', left?.id ?? blurred?.id ?? pageId, {
      x: 100,
      y: left ? 50 : 450,
      width: 140,
      height: 140,
      fills: [
        {
          type: 'IMAGE',
          imageHash: hash,
          color: { r: 0, g: 0, b: 0, a: 1 },
          visible: true,
          opacity: 1
        }
      ]
    })
    const moveLayer = (controller: TiledSceneController) => {
      if (left && right) {
        if (other) {
          graph.insertChildAt(other.id, right.id, 0)
          controller.invalidateStructure(other.id, right.id)
          controller.invalidateStructure(other.id, left.id)
        }
        graph.insertChildAt(layer.id, right.id, 0)
        controller.invalidateStructure(layer.id, right.id)
        controller.invalidateStructure(layer.id, left.id)
      } else {
        graph.updateNode(layer.id, { x: 1700 })
        controller.invalidateNode(layer.id, graph)
      }
    }
    return { graph, surface, renderer, moveLayer }
  }

  test.each([
    { zoom: 0.25, move: 'position' },
    { zoom: 0.7, move: 'position' },
    { zoom: 0.25, move: 'parent' },
    { zoom: 0.7, move: 'parent' },
    { zoom: 0.25, move: 'blurred-parent' },
    { zoom: 0.7, move: 'blurred-parent' },
    { zoom: 0.25, move: 'batched-parent' },
    { zoom: 0.7, move: 'batched-parent' }
  ])(
    'a moved image does not reappear at its old position when zoomed to $zoom ($move)',
    ({ zoom, move }) => {
      const { graph, surface, renderer, moveLayer } = movedImageScene(move)
      const clock = steppedClock()
      const controller = new TiledSceneController({ now: clock.now })
      const canvas = surface.getCanvas()
      const red = ([r = 0, g = 0, b = 0]: number[]) => r > 220 && g < 30 && b < 30
      const frame = (generation: number, navigation: number) => {
        canvas.clear(ck.WHITE)
        return controller.renderFrame(renderer, canvas, graph, generation, navigation)
      }
      try {
        for (let i = 0; i < 32; i++) frame(1, 0)
        expect(red(surfacePixels(ck, surface).at(150, 500))).toBe(true)
        moveLayer(controller)
        clock.step = 2
        // Wait only until the old visible location is cleared, not for every background tile.
        for (let i = 0; i < 24; i++) {
          frame(2, 0)
          if (!red(surfacePixels(ck, surface).at(150, 500))) break
        }
        expect(surfacePixels(ck, surface).at(150, 500)).toEqual([255, 255, 255, 255])
        renderer.zoom = zoom
        renderer.navigationPhase = 'zoom'
        const oldPosition = [Math.floor(150 * zoom), Math.floor(500 * zoom)] as const
        const newPosition = [Math.floor(1750 * zoom), Math.floor(500 * zoom)] as const
        const oldPixels: number[][] = []
        const unaffected = [
          [50, 50],
          [350, 150],
          [750, 250],
          [1150, 350]
        ].map(([x, y]) => [Math.floor(x * zoom), Math.floor(y * zoom)] as const)
        for (let i = 0; i < 24; i++) {
          if (i === 4) renderer.navigationPhase = 'idle'
          frame(2, 1)
          const pixels = surfacePixels(ck, surface)
          oldPixels.push(pixels.at(...oldPosition))
          for (const point of unaffected) {
            expect(pixels.at(...point)).toEqual([51, 102, 204, 255])
          }
        }
        expect(oldPixels.filter(red)).toEqual([])
        expect(red(surfacePixels(ck, surface).at(...newPosition))).toBe(true)
      } finally {
        controller.destroy()
        renderer.destroy()
      }
    }
  )

  test('redraws only the tiles of an image once its preview decodes', async () => {
    const graph = new SceneGraph()
    const page = expectDefined(graph.getPages()[0], 'page')
    const hash = 'red-square'
    graph.images.set(hash, encodedSquare(1, 0, 0))
    const node = graph.createNode('RECTANGLE', page.id, {
      x: 60,
      y: 40,
      width: 200,
      height: 160,
      fills: [
        {
          type: 'IMAGE',
          imageHash: hash,
          color: { r: 0, g: 0, b: 0, a: 1 },
          visible: true,
          opacity: 1
        }
      ]
    })
    graph.createNode('RECTANGLE', page.id, {
      x: 1000,
      y: 1000,
      width: 40,
      height: 40,
      fills: [solid(0, 0, 1)]
    })
    const renderer = testRenderer(ck, 320, 240)
    const { surface } = renderer
    const controller = renderer.tiledScene
    renderer.pageId = page.id
    renderer.pageColor = { r: 1, g: 1, b: 1, a: 1 }
    renderer.viewportWidth = 320
    renderer.viewportHeight = 240
    renderer.dpr = 1
    renderer.zoom = 1
    renderer.navigationPhase = 'idle'
    renderer.viewportImageRendering = true
    renderer.images.memoryGraph = graph
    let release: (() => void) | undefined
    const decoded = new Promise<void>((resolve) => {
      release = resolve
    })
    const edges: number[] = []
    const decoder: ImagePreviewDecoder = {
      decode: async (source, edge): Promise<ImagePreview> => {
        edges.push(edge)
        await decoded
        return { bytes: new Uint8Array(source), originalWidth: edge, originalHeight: edge }
      },
      destroy: mock()
    }
    renderer.images.previews.setDecoder(decoder)
    const ready: string[] = []
    renderer.images.onPreviewReady = (readyHash) => ready.push(readyHash)

    const canvas = surface.getCanvas()
    canvas.clear(ck.WHITE)
    let result = renderFramesWhile(controller, { renderer, graph }, 10, isPending)
    expect(result.covered).toBe(true)
    // The preview is still decoding, so the image draws nothing yet.
    expect(surfacePixels(ck, renderer.surface).at(160, 120)).toEqual([255, 255, 255, 255])
    expect(renderer.images.fillUsers.get(hash)).toEqual(new Set([node.id]))

    expectDefined(release, 'release')()
    await decoded
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0)
    })
    expect(ready).toEqual([hash])

    // The next frame invalidates only that node's tiles and renders them again.
    const invalidated = spyOn(controller, 'invalidateNode')
    renderer.flushDecodedPreviews(graph)
    expect(invalidated).toHaveBeenCalledWith(node.id, graph, 'refinement')
    canvas.clear(ck.WHITE)
    result = renderFramesWhile(controller, { renderer, graph }, 10, isPending)
    expect(result.covered).toBe(true)
    expect(surfacePixels(ck, renderer.surface).at(160, 120)).toEqual([255, 0, 0, 255])
    expect(edges).toEqual([256])

    // Four times closer, the tiles record the chunk again with a preview for their level.
    renderer.zoom = 4
    renderer.images.detailScale = 4
    renderFramesWhile(controller, { renderer, graph }, 10, isPending, 1, 1)
    expect(edges).toEqual([256, 1024])
  })

  test('a layer added to one page child keeps the tiles of the others', () => {
    const { graph, surface, renderer, pageId } = createGridScene(ck)
    const controller = stillController()
    try {
      expect(renderUntilSettled(controller, { renderer, graph }).covered).toBe(true)
      const farTile = { pageId, level: 1, x: 2, y: 1 }
      expect(controller.isRendered(farTile)).toBe(true)

      // A new layer inside the first grid square: only its tile re-renders.
      const first = expectDefined(graph.getChildren(pageId)[0], 'first square')
      const added = graph.createNode('RECTANGLE', first.id, {
        x: 10,
        y: 10,
        width: 20,
        height: 20,
        fills: [solid(1, 0, 0)]
      })
      controller.invalidateStructure(added.id, first.id)
      expect(controller.hasPendingWork()).toBe(true)
      const changed = controller.renderFrame(renderer, surface.getCanvas(), graph, 2, 0)
      expect(controller.isRendered(farTile)).toBe(true)
      expect(changed.metrics.interruptibleCompleted + changed.metrics.mandatoryCompleted).toBe(1)
      expect(changed.covered).toBe(true)

      // Deleting it again touches only that tile too.
      graph.deleteNode(added.id)
      controller.invalidateStructure(added.id, first.id)
      const deleted = controller.renderFrame(renderer, surface.getCanvas(), graph, 3, 0)
      expect(controller.isRendered(farTile)).toBe(true)
      expect(deleted.metrics.interruptibleCompleted + deleted.metrics.mandatoryCompleted).toBe(1)
      expect(deleted.covered).toBe(true)
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test('a layer moved between frames leaves no ghost behind and appears where it went', () => {
    const { graph, surface, renderer, pageId } = createGridScene(ck)
    const controller = stillController()
    try {
      // Two small frames, each one retained chunk, so a move must rebuild both chunks.
      const left = graph.createNode('FRAME', pageId, { x: 0, y: 400, width: 100, height: 100 })
      const right = graph.createNode('FRAME', pageId, { x: 200, y: 400, width: 100, height: 100 })
      const mover = graph.createNode('RECTANGLE', left.id, {
        x: 10,
        y: 10,
        width: 40,
        height: 40,
        fills: [solid(1, 0, 0)]
      })
      const rgbAt = (x: number, y: number) => surfacePixels(ck, surface).at(x, y).slice(0, 3)
      renderUntilSettled(controller, { renderer, graph })
      expect(rgbAt(30, 430)).toEqual([255, 0, 0])
      expect(rgbAt(230, 430)).toEqual([255, 255, 255])

      // Moved keeping its own coordinates, so it draws at the same offset in the other frame.
      graph.insertChildAt(mover.id, right.id, 0)
      // The editor reports a move to its new parent and to its old one.
      controller.invalidateStructure(mover.id, right.id)
      controller.invalidateStructure(mover.id, left.id)
      const moved = renderFramesWhile(controller, { renderer, graph }, 30, isPending, 2, 0)
      expect(moved.covered).toBe(true)
      expect(rgbAt(30, 430)).toEqual([255, 255, 255])
      expect(rgbAt(230, 430)).toEqual([255, 0, 0])
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  /**
   * One frame filling the viewport, a single chunk of few layers, holding a square in the top
   * left tile and another in the bottom right one.
   */
  function frameScene(frame: Parameters<SceneGraph['createNode']>[2] = {}) {
    const graph = new SceneGraph()
    const page = expectDefined(graph.getPages()[0], 'page')
    const holder = graph.createNode('FRAME', page.id, {
      x: 0,
      y: 0,
      width: 1280,
      height: 800,
      fills: [solid(1, 1, 1)],
      ...frame
    })
    const square = (x: number, y: number) =>
      graph.createNode('RECTANGLE', holder.id, {
        x,
        y,
        width: 80,
        height: 80,
        fills: [solid(0.2, 0.4, 0.8)]
      })
    const near = square(40, 40)
    square(1100, 600)
    const { surface, renderer } = idleRenderer(ck, page.id)
    const rgbAt = (x: number, y: number) => surfacePixels(ck, surface).at(x, y).slice(0, 3)
    return { graph, surface, renderer, pageId: page.id, holder, near, rgbAt }
  }

  function tilesRendered(result: ReturnType<SkiaRenderer['tiledScene']['renderFrame']>) {
    return result.metrics.interruptibleCompleted + result.metrics.mandatoryCompleted
  }

  test('a layer changed inside a frame redraws only its tiles, not the whole frame', () => {
    const { graph, surface, renderer, pageId, near, rgbAt } = frameScene()
    const controller = stillController()
    try {
      renderUntilSettled(controller, { renderer, graph })
      const farTile = { pageId, level: 1, x: 2, y: 1 }

      graph.updateNode(near.id, { fills: [solid(1, 0, 0)] })
      controller.invalidateNode(near.id, graph)
      const changed = controller.renderFrame(renderer, surface.getCanvas(), graph, 2, 0)

      expect(tilesRendered(changed)).toBe(1)
      expect(controller.isRendered(farTile)).toBe(true)
      expect(rgbAt(80, 80)).toEqual([255, 0, 0])
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test('a layer moved inside a frame redraws where it was and where it went', () => {
    const { graph, surface, renderer, near, rgbAt } = frameScene()
    const controller = stillController()
    try {
      renderUntilSettled(controller, { renderer, graph })

      graph.updateNode(near.id, { x: 600 })
      controller.invalidateNode(near.id, graph)
      // A second change before the next frame still redraws where the tiles last drew it.
      graph.updateNode(near.id, { x: 640 })
      controller.invalidateNode(near.id, graph)
      const moved = controller.renderFrame(renderer, surface.getCanvas(), graph, 2, 0)

      expect(tilesRendered(moved)).toBe(2)
      expect(rgbAt(80, 80)).toEqual([255, 255, 255])
      expect(rgbAt(680, 80)).toEqual([51, 102, 204])
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  const dropShadow = {
    type: 'DROP_SHADOW',
    color: { r: 0, g: 0, b: 0, a: 0.25 },
    offset: { x: 0, y: 4 },
    radius: 8,
    spread: 0,
    visible: true
  } as const

  test("a frame's shadow, cast from its layers, redraws the whole frame when one changes", () => {
    // With no fill of its own, the frame's shadow is its layers'.
    const { graph, surface, renderer, near } = frameScene({ fills: [], effects: [dropShadow] })
    const controller = stillController()
    try {
      renderUntilSettled(controller, { renderer, graph })

      graph.updateNode(near.id, { x: 600 })
      controller.invalidateNode(near.id, graph)
      const moved = controller.renderFrame(renderer, surface.getCanvas(), graph, 2, 0)

      expect(tilesRendered(moved)).toBe(6)
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test("a frame's shadow, cast from a fill over its layers, leaves a change to one where it is", () => {
    // A card's or a spec's fill covers its layers, so its shadow is the fill's alone.
    const { graph, surface, renderer, near, rgbAt } = frameScene({ effects: [dropShadow] })
    const controller = stillController()
    try {
      renderUntilSettled(controller, { renderer, graph })

      graph.updateNode(near.id, { x: 600 })
      controller.invalidateNode(near.id, graph)
      const moved = controller.renderFrame(renderer, surface.getCanvas(), graph, 2, 0)

      expect(tilesRendered(moved)).toBe(2)
      expect(rgbAt(80, 80)).toEqual([255, 255, 255])
      expect(rgbAt(640, 80)).toEqual([51, 102, 204])
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test('a mask redraws the whole frame when it changes, as it clips the layers above it', () => {
    const { graph, surface, renderer, near } = frameScene()
    graph.updateNode(near.id, { isMask: true })
    const controller = stillController()
    try {
      renderUntilSettled(controller, { renderer, graph })

      graph.updateNode(near.id, { x: 600 })
      controller.invalidateNode(near.id, graph)
      const moved = controller.renderFrame(renderer, surface.getCanvas(), graph, 2, 0)

      expect(tilesRendered(moved)).toBe(6)
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test('a mask hidden directly redraws the whole frame, as it no longer clips', () => {
    const { graph, surface, renderer, near } = frameScene()
    graph.updateNode(near.id, { isMask: true })
    const controller = stillController()
    try {
      renderUntilSettled(controller, { renderer, graph })

      graph.updateNode(near.id, { visible: false })
      controller.invalidateNode(near.id, graph)
      const hidden = controller.renderFrame(renderer, surface.getCanvas(), graph, 2, 0)

      expect(tilesRendered(hidden)).toBe(6)
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test('a frame drawn as one past the split size redraws whole, without recording its layers', () => {
    const { graph, surface, renderer, holder, near } = frameScene({ opacity: 0.9 })
    for (let index = 0; index < 40; index++) {
      graph.createNode('RECTANGLE', holder.id, {
        x: 300 + (index % 10) * 20,
        y: 300 + Math.floor(index / 10) * 20,
        width: 10,
        height: 10,
        fills: [solid(0.5, 0.5, 0.5)]
      })
    }
    const controller = stillController()
    try {
      renderUntilSettled(controller, { renderer, graph })

      graph.updateNode(near.id, { fills: [solid(1, 0, 0)] })
      controller.invalidateNode(near.id, graph)
      const changed = controller.renderFrame(renderer, surface.getCanvas(), graph, 2, 0)

      expect(tilesRendered(changed)).toBe(6)
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test('a font arrival redraws only the text that waited for it', () => {
    const { graph, surface, renderer, pageId } = createGridScene(ck)
    const text = graph.createNode('TEXT', pageId, { x: 20, y: 20, width: 100, height: 30 })
    const controller = renderer.tiledScene
    try {
      const result = renderUntilSettled(controller, { renderer, graph })
      expect(result.covered).toBe(true)
      expect(result.backgroundPending).toBe(false)
      renderer.invalidateNodesForFonts(graph, [pageId])
      expect(controller.hasPendingWork()).toBe(true)
      const redraw = controller.renderFrame(renderer, surface.getCanvas(), graph, 1, 0)
      expect(redraw.metrics.interruptibleCompleted).toBe(1)
      expect(controller.isRendered({ pageId, level: 1, x: 0, y: 0 })).toBe(true)
      void text
    } finally {
      renderer.destroy()
    }
  })
})

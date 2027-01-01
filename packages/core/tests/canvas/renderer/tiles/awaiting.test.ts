import { beforeAll, describe, expect, spyOn, test } from 'bun:test'

import { surfacePixels } from '#core-tests/helpers/pixels'

import { getCanvasKit } from '@open-pencil/core/canvaskit'

import { TiledSceneController } from '#core/canvas/renderer/tiles'
import { MAX_AWAITING_TILES, MAX_HELD_TILES } from '#core/canvas/renderer/tiles/awaiting'

import { createGridScene, isUnsettled, renderFramesWhile, renderUntilSettled } from './helpers'

let ck: Awaited<ReturnType<typeof getCanvasKit>>

beforeAll(async () => {
  ck = await getCanvasKit()
})

/**
 * A scene whose tiles find WebGL still compiling their programs until `ready` is set, or, on
 * surfaces made from then on, `newReady`.
 */
function compilingScene() {
  const scene = createGridScene(ck)
  const programs = { ready: false, newReady: false, asked: 0 }
  const makeSurface = scene.renderer.surface.makeSurface.bind(scene.renderer.surface)
  spyOn(scene.renderer.surface, 'makeSurface').mockImplementation((info) => {
    const surface = makeSurface(info)
    if (!surface) return surface
    const flush = surface.tryFlush.bind(surface)
    const { newReady } = programs
    spyOn(surface, 'tryFlush').mockImplementation(() => {
      programs.asked++
      return (programs.ready || newReady) && flush()
    })
    return surface
  })
  const controller = new TiledSceneController({ now: () => 0 })
  return {
    ...scene,
    controller,
    programs,
    destroy: () => {
      controller.destroy()
      scene.renderer.destroy()
    }
  }
}

describe('tiles whose programs are compiling', () => {
  test('stay unsettled without being drawn again, and appear once their programs are ready', () => {
    const { controller, programs, renderer, graph, surface, destroy } = compilingScene()
    try {
      const first = controller.renderFrame(renderer, surface.getCanvas(), graph, 1, 0)
      expect(first.pending).toBe(true)
      expect(first.metrics.mandatoryCompleted).toBe(0)

      const second = controller.renderFrame(renderer, surface.getCanvas(), graph, 1, 0)
      expect(second.pending).toBe(true)
      expect(second.metrics.totalChunks).toBe(0)

      programs.ready = true
      const settled = renderUntilSettled(controller, { renderer, graph })
      expect(settled.covered).toBe(true)
      expect(isUnsettled(settled)).toBe(false)
      expect(surfacePixels(ck, surface).at(40, 40)).toEqual([51, 102, 204, 255])
    } finally {
      destroy()
    }
  })

  test('leave the previous level on screen after a zoom', () => {
    const { controller, programs, renderer, graph, surface, destroy } = compilingScene()
    try {
      programs.ready = true
      renderUntilSettled(controller, { renderer, graph })

      programs.ready = false
      renderer.zoom = 2
      const zoomed = renderFramesWhile(controller, { renderer, graph }, 0, () => false, 1, 1)
      expect(zoomed.pending).toBe(true)
      expect(zoomed.uncoveredContentAreaCount).toBe(0)
      expect(surfacePixels(ck, surface).at(80, 80)).toEqual([51, 102, 204, 255])
    } finally {
      destroy()
    }
  })

  test('are not waited for after an edit, which what stands in for them lacks', () => {
    const { controller, programs, renderer, graph, pageId, surface, destroy } = compilingScene()
    try {
      programs.ready = true
      renderUntilSettled(controller, { renderer, graph })

      programs.ready = false
      const [first] = graph.getChildren(pageId)
      graph.updateNode(first.id, {
        fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
      })
      controller.invalidateNode(first.id, graph)
      renderFramesWhile(controller, { renderer, graph }, 30, (frame) => frame.pending, 2)
      expect(surfacePixels(ck, surface).at(40, 40)).toEqual([255, 0, 0, 255])
    } finally {
      destroy()
    }
  })

  test('are drawn again when the content changes before they are ready', () => {
    const { controller, programs, renderer, graph, pageId, surface, destroy } = compilingScene()
    try {
      controller.renderFrame(renderer, surface.getCanvas(), graph, 1, 0)
      const [first] = graph.getChildren(pageId)
      graph.updateNode(first.id, {
        fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
      })
      controller.invalidateNode(first.id, graph)

      programs.ready = true
      renderFramesWhile(controller, { renderer, graph }, 30, isUnsettled, 2)
      expect(surfacePixels(ck, surface).at(40, 40)).toEqual([255, 0, 0, 255])
    } finally {
      destroy()
    }
  })
  const RED = [
    { type: 'SOLID' as const, color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
  ]

  test('are waited for when only an image under them got sharper', () => {
    const { controller, programs, renderer, graph, pageId, surface, destroy } = compilingScene()
    try {
      programs.ready = true
      renderUntilSettled(controller, { renderer, graph })

      programs.ready = false
      const [first] = graph.getChildren(pageId)
      graph.updateNode(first.id, { fills: RED })
      controller.invalidateNode(first.id, graph, 'refinement')
      const waiting = renderFramesWhile(controller, { renderer, graph }, 3, isUnsettled, 2)
      expect(waiting.pending).toBe(true)
      expect(waiting.uncoveredContentAreaCount).toBe(0)
      expect(surfacePixels(ck, surface).at(40, 40)).toEqual([51, 102, 204, 255])

      programs.ready = true
      renderFramesWhile(controller, { renderer, graph }, 30, isUnsettled, 2)
      expect(surfacePixels(ck, surface).at(40, 40)).toEqual([255, 0, 0, 255])
    } finally {
      destroy()
    }
  })

  test.each([
    { order: ['refinement', 'change'] as const },
    { order: ['change', 'refinement'] as const }
  ])('are not waited for when an edit joins a sharper image: $order', ({ order }) => {
    const { controller, programs, renderer, graph, pageId, surface, destroy } = compilingScene()
    try {
      programs.ready = true
      renderUntilSettled(controller, { renderer, graph })

      programs.ready = false
      const [first] = graph.getChildren(pageId)
      graph.updateNode(first.id, { fills: RED })
      for (const reason of order) controller.invalidateNode(first.id, graph, reason)
      renderFramesWhile(controller, { renderer, graph }, 30, (frame) => frame.pending, 2)
      expect(surfacePixels(ck, surface).at(40, 40)).toEqual([255, 0, 0, 255])
    } finally {
      destroy()
    }
  })

  test('never hold more surfaces than the queue has room for', () => {
    const { controller, programs, renderer, graph, pageId, destroy } = compilingScene()
    try {
      // Tiles of 512 pixels: this view plans more of them at once than may wait.
      graph.createNode('RECTANGLE', pageId, { width: 1200, height: 1000, fills: RED })
      renderer.viewportWidth = 6000
      renderer.viewportHeight = 5000
      renderer.zoom = 5
      renderFramesWhile(controller, { renderer, graph }, 5, () => true)
      expect(controller.awaiting.size()).toBe(MAX_AWAITING_TILES)

      programs.ready = true
      expect(renderFramesWhile(controller, { renderer, graph }, 60, isUnsettled).covered).toBe(true)
    } finally {
      destroy()
    }
  })

  /** Fills the queue with the tiles of a page zoomed far in, then leaves that page. */
  function abandonFullPage({ controller, renderer, graph }: ReturnType<typeof compilingScene>) {
    renderer.viewportWidth = 6000
    renderer.viewportHeight = 5000
    renderer.zoom = 5
    renderFramesWhile(controller, { renderer, graph }, 5, () => true)
    controller.invalidate()
    renderer.viewportWidth = 1280
    renderer.viewportHeight = 800
  }

  test('leave room for the next page, whose programs may be ready', () => {
    const scene = compilingScene()
    const { controller, programs, renderer, graph, pageId, destroy } = scene
    try {
      graph.createNode('RECTANGLE', pageId, { width: 1200, height: 1000, fills: RED })
      abandonFullPage(scene)
      expect(controller.awaiting.size()).toBe(MAX_AWAITING_TILES)

      programs.newReady = true
      const next = renderFramesWhile(controller, { renderer, graph }, 5, (frame) => frame.pending)
      expect(next.covered).toBe(true)
      expect(controller.awaiting.size()).toBe(MAX_AWAITING_TILES)
    } finally {
      destroy()
    }
  })

  test('do not keep the next page from drawing when several pages left them', () => {
    const scene = compilingScene()
    const { controller, renderer, graph, pageId, destroy } = scene
    try {
      graph.createNode('RECTANGLE', pageId, { width: 1200, height: 1000, fills: RED })
      abandonFullPage(scene)
      abandonFullPage(scene)
      expect(controller.awaiting.size()).toBe(MAX_HELD_TILES)

      const next = renderFramesWhile(controller, { renderer, graph }, 5, (frame) => frame.pending)
      expect(next.covered).toBe(true)
      expect(controller.awaiting.size()).toBe(MAX_HELD_TILES)
    } finally {
      destroy()
    }
  })

  test('are submitted while the scene is drawn directly', () => {
    const { programs, renderer, graph, destroy } = compilingScene()
    const drawDirectly = () => renderer.render(graph, new Set(), { playing: true }, 1, 'scene')
    try {
      renderer.render(graph, new Set(), {}, 1, 'scene')
      expect(renderer.tiledScene.awaiting.size()).toBeGreaterThan(0)

      renderer.tiledSceneBackgroundPending = false
      drawDirectly()
      expect(renderer.tiledSceneBackgroundPending).toBe(true)

      programs.ready = true
      for (let frame = 0; frame < 30; frame++) drawDirectly()
      expect(renderer.tiledScene.awaiting.size()).toBe(0)
      expect(renderer.tiledSceneBackgroundPending).toBe(false)
    } finally {
      destroy()
    }
  })

  test('keep waiting through a change elsewhere on the page', () => {
    const { controller, programs, renderer, graph, pageId, destroy } = compilingScene()
    try {
      controller.renderFrame(renderer, renderer.surface.getCanvas(), graph, 1, 0)
      renderFramesWhile(controller, { renderer, graph }, 5, () => true)
      const drawn = controller.awaiting.size()
      expect(drawn).toBeGreaterThan(1)

      // The last square lies in the right column of tiles, away from the first tile.
      const last = graph.getChildren(pageId)[47]
      graph.updateNode(last.id, { fills: RED })
      controller.invalidateNode(last.id, graph)
      programs.ready = true
      const next = controller.renderFrame(renderer, renderer.surface.getCanvas(), graph, 2, 0)
      expect(next.metrics.totalChunks).toBeLessThan(48)
      expect(controller.visibleTilesRendered).toBeGreaterThan(0)
    } finally {
      destroy()
    }
  })
})

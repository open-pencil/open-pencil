import { beforeAll, describe, expect, test } from 'bun:test'

import {
  createGridScene,
  steppedClock,
  isUnsettled,
  renderFramesWhile,
  renderUntilSettled,
  stillController
} from '#core-tests/canvas/renderer/tiles/helpers'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { expectDefined } from '@open-pencil/test-support/assert'
import { solid } from '@open-pencil/test-support/paints'

import { TiledSceneController } from '#core/canvas/renderer/tiles'
import { someLevelHoldsPage } from '#core/canvas/renderer/tiles/snapshot'

/** A viewport one row of tiles high, for tests of many frames, whose time goes to drawing them. */
const ONE_ROW = { width: 640, height: 400 }

let ck: Awaited<ReturnType<typeof getCanvasKit>>

beforeAll(async () => {
  ck = await getCanvasKit()
})

describe('background tile stages', () => {
  test('reports background work until the ring, page copy, pyramid, and backdrop are built', () => {
    const { graph, surface, renderer } = createGridScene(ck)
    const controller = stillController()
    try {
      let result = controller.renderFrame(renderer, surface.getCanvas(), graph, 1, 0)
      expect(result.covered).toBe(true)
      expect(result.pending).toBe(false)
      expect(result.backgroundPending).toBe(true)
      let frames = 0
      while (result.backgroundPending && frames < 20) {
        result = controller.renderFrame(renderer, surface.getCanvas(), graph, 1, 0)
        frames++
      }
      expect(result.backgroundPending).toBe(false)
      expect(frames).toBeGreaterThan(1)
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test.each([
    { between: 'several frames', frames: 5 },
    { between: 'one frame', frames: 0 }
  ])('draws the page copy a second into steady edits with $between between them', ({ frames }) => {
    const { graph, renderer, pageId } = createGridScene(ck, ONE_ROW)
    // At 4× the page is wider than the view, so the whole of it is only in the page copy.
    renderer.zoom = 4
    let time = 0
    const controller = new TiledSceneController({ now: () => time })
    const [edited] = graph.getChildren(pageId)
    const holdsPage = (generation: number) => {
      const tiles = expectDefined(
        controller.readyPageTiles(renderer, graph, pageId),
        'tiles without pending edits'
      )
      return someLevelHoldsPage(tiles, generation)
    }
    try {
      renderer.fontsLoaded = true
      renderUntilSettled(controller, { renderer, graph })
      expect(holdsPage(1)).toBe(true)

      // An edit every 100 ms, never the quiet spell the other stages wait for.
      const drawnAt: number[] = []
      for (let generation = 2; generation <= 26; generation++) {
        time += 100
        graph.updateNode(edited.id, { fills: [solid(generation / 26, 0, 0)] })
        controller.invalidateNode(edited.id, graph)
        renderFramesWhile(controller, { renderer, graph }, frames, () => true, generation)
        if (holdsPage(generation)) drawnAt.push(time)
      }
      expect(drawnAt).toEqual([1100, 2100])
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test.each([
    { edits: 'pausing edits', gap: 100, pause: 300, drawnDuring: 15 },
    { edits: 'steady edits', gap: 100, pause: 0, drawnDuring: 1 }
  ])(
    'keeps drawing the page copy after $edits once tiles of views left behind fill the cache',
    ({ gap, pause, drawnDuring }) => {
      const { graph, renderer, pageId } = createGridScene(ck, ONE_ROW)
      renderer.zoom = 4
      renderer.fontsLoaded = true
      let time = 0
      // Room for the six tiles at and around the view and the page copy, but not for every view
      // the canvas visits.
      const controller = new TiledSceneController({
        now: () => time,
        tileCacheBudget: (viewportBytes) => viewportBytes * 2.5
      })
      const edited = expectDefined(graph.getChildren(pageId).at(-1), 'last layer')
      try {
        for (const [navigation, panX] of [0, -1200, -2400, -3600].entries()) {
          renderer.panX = panX
          renderFramesWhile(controller, { renderer, graph }, 20, () => true, 1, navigation)
        }
        const holdsPage = (at: number) => {
          const tiles = controller.readyPageTiles(renderer, graph, pageId)
          return tiles !== null && someLevelHoldsPage(tiles, at)
        }
        let generation = 1
        let drawn = 0
        for (let edit = 0; edit < 15; edit++) {
          time += gap
          generation++
          graph.updateNode(edited.id, { fills: [solid(edit / 15, 0, 0)] })
          controller.invalidateNode(edited.id, graph)
          renderFramesWhile(controller, { renderer, graph }, 0, () => false, generation, 3)
          time += pause
          renderFramesWhile(controller, { renderer, graph }, 5, () => true, generation, 3)
          if (holdsPage(generation)) drawn++
        }
        expect(drawn).toBe(drawnDuring)
        time += 1000
        const settled = renderFramesWhile(
          controller,
          { renderer, graph },
          40,
          isUnsettled,
          generation,
          3
        )
        expect(settled.backgroundPending).toBe(false)
        expect(holdsPage(generation)).toBe(true)
      } finally {
        controller.destroy()
        renderer.destroy()
      }
    }
  )

  test('draws the page copy without a view change once the cache has room for it', () => {
    const { graph, renderer, pageId } = createGridScene(ck)
    renderer.zoom = 4
    renderer.fontsLoaded = true
    let time = 0
    let room = 0
    const controller = new TiledSceneController({
      now: () => time,
      tileCacheBudget: (viewportBytes) => viewportBytes * room
    })
    const holdsPage = () => {
      const tiles = controller.readyPageTiles(renderer, graph, pageId)
      return tiles !== null && someLevelHoldsPage(tiles, 1)
    }
    try {
      room = 0.5
      time += 1000
      renderFramesWhile(controller, { renderer, graph }, 20, () => true)
      expect(holdsPage()).toBe(false)
      room = 12
      renderFramesWhile(controller, { renderer, graph }, 20, () => true)
      expect(holdsPage()).toBe(true)
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })

  test('sizes the tile cache to the viewport and stops background work a smaller one cannot hold', () => {
    const { graph, surface, renderer } = createGridScene(ck)
    const tileBytes = 512 * 512 * 4
    const sized = stillController()
    try {
      sized.renderFrame(renderer, surface.getCanvas(), graph, 1, 0)
      // 1280 × 800 at DPR 1 is 3 × 2 tiles plus one each way, held twelve times over.
      expect(sized.tileCacheBytes()).toBe(4 * 3 * tileBytes * 12)
      // A DPR 2 viewport twice as large would want more than the 768 MB ceiling.
      renderer.dpr = 2
      renderer.viewportWidth = 2560
      renderer.viewportHeight = 1600
      sized.renderFrame(renderer, surface.getCanvas(), graph, 1, 0)
      expect(sized.tileCacheBytes()).toBe(768 * 1024 * 1024)

      // A device that reports 4 GB lends the tiles a sixteenth of it.
      sized.setMemory({ deviceBytes: 4 * 1024 ** 3 })
      expect(sized.tileCacheBytes()).toBe(256 * 1024 * 1024)
      // A hidden canvas keeps one viewport of tiles, to show again, until it is back.
      sized.setMemory({ deviceBytes: 4 * 1024 ** 3, hidden: true })
      expect(sized.tileCacheBytes()).toBe(11 * 8 * tileBytes)
      sized.setMemory({ deviceBytes: 4 * 1024 ** 3 })
      expect(sized.tileCacheBytes()).toBe(256 * 1024 * 1024)
      // However little the device has, the visible tiles fit, or the view would never finish.
      sized.setMemory({ deviceBytes: 512 * 1024 ** 2 })
      expect(sized.tileCacheBytes()).toBe(11 * 8 * tileBytes)
    } finally {
      sized.destroy()
    }
    renderer.dpr = 1
    renderer.viewportWidth = 1280
    renderer.viewportHeight = 800
    // Room for the six visible tiles and little else: the ring would evict them.
    const small = new TiledSceneController({ now: () => 0, tileCacheBudget: () => 8 * tileBytes })
    try {
      let result = small.renderFrame(renderer, surface.getCanvas(), graph, 1, 0)
      expect(result.covered).toBe(true)
      let frames = 0
      while (result.backgroundPending && frames < 20) {
        result = small.renderFrame(renderer, surface.getCanvas(), graph, 1, 0)
        frames++
      }
      expect(result.backgroundPending).toBe(false)
      expect(frames).toBeLessThan(20)
      // The visible tiles survived the attempt, and idle frames stay idle.
      const idle = small.renderFrame(renderer, surface.getCanvas(), graph, 1, 0)
      expect(idle.covered).toBe(true)
      expect(idle.metrics.interruptibleCompleted).toBe(0)
      expect(idle.backgroundPending).toBe(false)
    } finally {
      small.destroy()
      renderer.destroy()
    }
  })

  test('builds a pyramid of downsampled levels once the visible level settles', () => {
    const { graph, surface, renderer, pageId } = createGridScene(ck)
    const clock = steppedClock()
    const controller = new TiledSceneController({ now: clock.now })
    try {
      const result = renderFramesWhile(controller, { renderer, graph }, 12, () => true)
      expect(result.covered).toBe(true)
      expect(result.pending).toBe(false)
      // The 1280×800 viewport at level 1 is five by four tiles; its halves exist down to one tile.
      expect(controller.isRendered({ pageId, level: 0.5, x: 0, y: 0 })).toBe(true)
      expect(controller.isRendered({ pageId, level: 0.25, x: 0, y: 0 })).toBe(true)
      expect(controller.isRendered({ pageId, level: 0.125, x: 0, y: 0 })).toBe(true)

      // Far out, the pyramid still stands in for everything that was rendered.
      clock.step = 10
      renderer.zoom = 1 / 16
      renderer.navigationPhase = 'zoom'
      const zoomed = controller.renderFrame(renderer, surface.getCanvas(), graph, 1, 1)
      expect(zoomed.fallbackTileCount).toBeGreaterThan(0)
    } finally {
      controller.destroy()
      renderer.destroy()
    }
  })
})

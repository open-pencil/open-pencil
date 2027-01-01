import type { Page } from '@playwright/test'

import type { ViewportTransform } from '@open-pencil/core/geometry'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { expect } from '#tests/e2e/fixtures'
import type { CanvasHelper } from '#tests/helpers/canvas'
import { fontNotice } from '#tests/helpers/fonts/notice'
import { pageModule } from '#tests/helpers/runner/browser/handle'

/** A scene builder: draws on a graph's page, may take more arguments, and may return what it made. */
type SceneBuilder = (graph: SceneGraph, pageId: string, ...args: never[]) => unknown

/** The names in a scene module that are builders. */
export type SceneName<Module> = {
  [Name in keyof Module]: Module[Name] extends SceneBuilder ? Name : never
}[keyof Module] &
  string

type SceneArgs<Builder> = Builder extends (
  graph: SceneGraph,
  pageId: string,
  ...args: infer Args
) => unknown
  ? Args
  : never

type SceneResult<Builder> = Builder extends (...args: never[]) => infer Result
  ? Awaited<Result>
  : never

/**
 * Waits until the tiled scene covers the canvas with no tile work left, the background stages
 * after the quiet spell included. A new scene's tiles take several frames on a slow machine, and
 * a screenshot taken earlier shows the overlay over layers not drawn yet, or edges the background
 * stages have still to redraw. A live preview never settles, so wait only for a scene at rest.
 */
export async function waitForSettledScene(page: Page) {
  // The renderer's flags describe the last frame drawn, which may predate a requested render:
  // ask for one more frame and wait until a canvas shows it, then until its tiles are done.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        store.requestRepaint()
        const requested = store.state.renderVersion
        const stop = store.onEditorEvent('render:presented', ({ renderVersion }) => {
          if (renderVersion < requested) return
          stop()
          resolve()
        })
      })
  )
  await page.waitForFunction(sceneSettledInPage)
}

/**
 * The canvas's top-left region with the scene's origin at its top left. A missing face's notice
 * moves the canvas, and the view pans to keep the drawing in place on screen, so the shot waits for
 * the notice (`fontNotice`) to show or go as the scene's fonts say, then puts the view back.
 */
export async function canvasAtOrigin(
  canvas: CanvasHelper,
  missingFace: boolean,
  size?: { width: number; height: number }
) {
  await expect(fontNotice(canvas.page)).toHaveCount(missingFace ? 1 : 0)
  await canvas.setView({ panX: 0, panY: 0, zoom: 1 })
  await waitForSettledScene(canvas.page)
  return canvas.screenshotCanvasRegion(size?.width, size?.height)
}

/** Fails on a single differing pixel, for drawings too small for the default tolerance to notice. */
const EXACT_PIXELS = { maxDiffPixelRatio: 0, threshold: 0 }

type SnapshotTolerance = { maxDiffPixels?: number; maxDiffPixelRatio?: number; threshold?: number }

/**
 * Compares the canvas's top-left region with the snapshot `${name}.png`, after checking that the
 * page raised no errors. It takes the canvas as it stands: a test whose scene is still drawing
 * waits for it first (`waitForSettledScene`).
 */
export async function expectCanvas(
  canvas: CanvasHelper,
  name: string,
  {
    region,
    exact = false,
    tolerance
  }: {
    region?: { width: number; height: number }
    exact?: boolean
    tolerance?: SnapshotTolerance
  } = {}
) {
  canvas.assertNoErrors()
  const shot = await canvas.screenshotCanvasRegion(region?.width, region?.height)
  expect(shot).toMatchSnapshot(`${name}.png`, exact ? EXACT_PIXELS : tolerance)
}

function sceneSettledInPage(): boolean {
  const store = window.openPencil?.getStore?.()
  const renderer = store?.canvasRenderers.find((r) => r.tracksSceneSettlement)
  return Boolean(
    store?.state.navigation.phase === 'idle' &&
    renderer &&
    renderer.tiledSceneCovered &&
    !renderer.tiledScenePending &&
    !renderer.tiledSceneBackgroundPending &&
    !renderer.tiledScene.hasPendingWork()
  )
}

/**
 * `waitForSettledScene` for a page whose clock the test holds still (`withHeldClock`), where the
 * canvas draws only as the test moves the clock: moves it a frame at a time until the scene settles.
 */
export async function settleSceneOnHeldClock(page: Page) {
  await expect
    .poll(async () => {
      await page.clock.runFor(100)
      return page.evaluate(sceneSettledInPage)
    })
    .toBe(true)
}

/** Loads the fonts of the texts `ids` names, then waits for the scene drawn with them to settle. */
export async function loadSceneFonts(page: Page, ids: string[]) {
  await page.evaluate(async (textIds) => {
    const store = window.openPencil?.getStore?.()
    await store?.loadFontsForNodes(textIds)
    store?.requestRender()
  }, ids)
  await waitForSettledScene(page)
}

/**
 * Waits until the canvas has followed its area's size. It follows through a resize observer a
 * frame after the area changes, as when the window resizes or a notice above it goes, and moves
 * the view to keep the drawing in place, measures the editor's viewport, and sizes its pixels in
 * that same step, rounding the area's edges to whole pixels as `sizeCanvas` does.
 */
export async function waitForCanvasToFitArea(page: Page) {
  await page.waitForFunction(() => {
    const area = document.querySelector<HTMLElement>('[data-test-id="canvas-area"]')
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-test-id="scene-canvas-element"]'
    )
    const viewport = window.openPencil?.getStore?.().getViewportSize()
    if (!area || !canvas || !viewport) return false
    const box = area.getBoundingClientRect()
    const width = Math.round(box.right) - Math.round(box.left)
    const height = Math.round(box.bottom) - Math.round(box.top)
    const dpr = window.devicePixelRatio || 1
    return (
      viewport.width === width &&
      viewport.height === height &&
      canvas.width === Math.round(width * dpr) &&
      canvas.height === Math.round(height * dpr)
    )
  })
}

/** Shows the open page at `view`: its zoom, and where the canvas origin sits in the canvas. */
export function showView(page: Page, view: ViewportTransform) {
  return page.evaluate((next) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.state.zoom = next.zoom
    store.state.panX = next.panX
    store.state.panY = next.panY
    store.requestRender()
  }, view)
}

/**
 * The builders of a scene module, run in the page on the open page's graph. `moduleURL` is the
 * module's path from the repository root, such as `/tests/helpers/canvas/blend/scene.ts`, which the
 * page loads from the browser test registry, so a scene draws with the page's own SceneGraph. Building clears the selection,
 * waits for the redrawn scene to settle, and returns what the builder returned.
 */
export function pageScene<Module>(page: () => Page, moduleURL: string) {
  return {
    async build<Name extends SceneName<Module>>(
      name: Name,
      ...args: SceneArgs<Module[Name]>
    ): Promise<SceneResult<Module[Name]>> {
      const scenes = await pageModule<Record<string, (...args: unknown[]) => unknown>>(
        page(),
        moduleURL
      )
      const built = await scenes.evaluate(
        async (scenes, { url, builder, builderArgs }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          const scene = scenes[builder]
          if (!scene) throw new Error(`${url} has no scene ${builder}`)
          const built = await scene(store.graph, store.state.currentPageId, ...builderArgs)
          store.clearSelection()
          store.requestRender()
          return built
        },
        { url: moduleURL, builder: name, builderArgs: args }
      )
      await waitForSettledScene(page())
      return built as SceneResult<Module[Name]>
    }
  }
}

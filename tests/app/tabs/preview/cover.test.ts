import { afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'

import { effectScope } from 'vue'

import { EDIT_VIEW, NO_HOST_RESTRICTIONS } from '@open-pencil/core'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import * as thumbnails from '@/app/recent-files/thumbnails'
import { refreshTabPreview, tabPreviewURL } from '@/app/tabs/preview/cover'

let ck: Awaited<ReturnType<typeof getCanvasKit>>
const cleanups: Array<() => void> = []

beforeAll(async () => {
  ck = await getCanvasKit()
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

function shownTab() {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  graph.createNode('RECTANGLE', page.id, { width: 100, height: 100 })
  const other = graph.addPage('Other')
  const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(800, 400), 'surface'))
  Object.assign(renderer, {
    pageId: page.id,
    viewportWidth: 800,
    viewportHeight: 400,
    dpr: 1,
    zoom: 1,
    navigationPhase: 'idle',
    fontsLoaded: true
  })
  const scope = effectScope()
  cleanups.push(() => {
    scope.stop()
    renderer.destroy()
  })
  const store: Parameters<typeof refreshTabPreview>[0] = {
    graph,
    renderer,
    canvasRenderers: [renderer],
    state: {
      currentPageId: page.id,
      canvasVersion: 1,
      documentKind: 'design',
      canvasView: EDIT_VIEW,
      hostRestrictions: NO_HOST_RESTRICTIONS
    } as Parameters<typeof refreshTabPreview>[0]['state'],
    getDocumentFilePath: () => null,
    runInScope: (run) => scope.run(run),
    isPagePending: () => false,
    onEditorEvent: () => () => undefined
  }
  const drawTiles = () => {
    for (let frame = 0; frame < 60; frame++) {
      const canvas = renderer.surface.getCanvas()
      const result = renderer.tiledScene.renderFrame(renderer, canvas, graph, 1, 0)
      if (result.covered && !result.pending) return
    }
  }
  return { store, drawTiles, otherPageId: other.id }
}

describe('tab preview of a page', () => {
  test('waits for the tiles rather than draw the scene, then draws from them', () => {
    const { store, drawTiles } = shownTab()
    const fromScene = spyOn(thumbnails, 'drawHomeCardCover')
    cleanups.push(() => fromScene.mockRestore())

    expect(refreshTabPreview(store)).toBe(true)
    expect(tabPreviewURL(store)).toBeNull()

    drawTiles()
    expect(refreshTabPreview(store)).toBe(false)
    expect(tabPreviewURL(store)).toStartWith('blob:')
    expect(fromScene).not.toHaveBeenCalled()
  })

  test('does not ask again while another page shows', () => {
    const { store, otherPageId } = shownTab()
    store.state.currentPageId = otherPageId
    expect(refreshTabPreview(store)).toBe(false)
  })
})

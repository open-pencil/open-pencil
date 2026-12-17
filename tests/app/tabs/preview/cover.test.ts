import { afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'

import { effectScope, shallowReactive } from 'vue'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createInitialAppEditorState } from '@/app/editor/session/types'
import * as thumbnails from '@/app/recent-files/thumbnails'
import { refreshTabPreview, tabPreviewURL } from '@/app/tabs/preview/cover'

import { drawTiles, pageRenderer } from '#tests/helpers/tabs/page-tiles'

let ck: Awaited<ReturnType<typeof getCanvasKit>>
const cleanups: Array<() => void> = []

beforeAll(async () => {
  ck = await getCanvasKit()
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

/** Twice as wide as the largest page the canvas's tiles can hold whole. */
const TOO_WIDE_FOR_TILES = 2 ** 20

function shownTab({ width = 100 }: { width?: number } = {}) {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  graph.createNode('RECTANGLE', page.id, { width, height: 100 })
  const other = graph.addPage('Other')
  const renderer = pageRenderer(ck, page.id)
  const scope = effectScope()
  cleanups.push(() => {
    scope.stop()
    renderer.destroy()
  })
  const store: Parameters<typeof refreshTabPreview>[0] = {
    graph,
    renderer,
    canvasRenderers: [renderer],
    state: shallowReactive({ ...createInitialAppEditorState(page.id), canvasVersion: 1 }),
    getDocumentFilePath: () => null,
    runInScope: (run) => scope.run(run),
    isPagePending: () => false,
    onEditorEvent: () => () => undefined
  }
  return { store, renderer, otherPageId: other.id }
}

describe('tab preview of a page', () => {
  test('waits for the tiles rather than draw the scene, then draws from them', () => {
    const { store, renderer } = shownTab()
    const fromScene = spyOn(thumbnails, 'drawHomeCardCover')
    cleanups.push(() => fromScene.mockRestore())

    expect(refreshTabPreview(store)).toBe(true)
    expect(tabPreviewURL(store)).toBeNull()

    drawTiles(renderer, store.graph)
    expect(refreshTabPreview(store)).toBe(false)
    expect(tabPreviewURL(store)).toStartWith('blob:')
    expect(fromScene).not.toHaveBeenCalled()
  })

  test('draws a page too large for the tiles from the scene', () => {
    const { store } = shownTab({ width: TOO_WIDE_FOR_TILES })
    expect(refreshTabPreview(store)).toBe(false)
    expect(tabPreviewURL(store)).toStartWith('blob:')
  })

  test('does not ask again while another page shows', () => {
    const { store, otherPageId } = shownTab()
    store.state.currentPageId = otherPageId
    expect(refreshTabPreview(store)).toBe(false)
  })
})

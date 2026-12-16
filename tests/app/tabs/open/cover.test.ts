import { afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'

import { createEditor, EDIT_VIEW, NO_HOST_RESTRICTIONS } from '@open-pencil/core'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { BOARD_GRID } from '@open-pencil/core/constants'
import { readCachedThumbnail, renderThumbnail } from '@open-pencil/core/io/formats/raster'
import { SceneGraph } from '@open-pencil/scene-graph'
import { setDocumentThumbnail } from '@open-pencil/scene-graph/thumbnail'
import { expectDefined } from '@open-pencil/test-support/assert'

import { drawHomeCardCover, homeCardCoverFromTiles } from '@/app/recent-files/thumbnails'
import {
  coverFromShownTiles,
  type CoverDocument,
  type CoverWait,
  forgetOpenedFigCover,
  refreshOpenedFigCover
} from '@/app/tabs/open/cover'

import { drawTiles, pageRenderer } from '#tests/helpers/tabs/page-tiles'

let ck: Awaited<ReturnType<typeof getCanvasKit>>
const cleanups: Array<() => void> = []

beforeAll(async () => {
  ck = await getCanvasKit()
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

function squaresGraph() {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  for (let index = 0; index < 6; index++) {
    graph.createNode('RECTANGLE', page.id, { x: index * 120, y: 0, width: 100, height: 100 })
  }
  return { graph, pageId: page.id }
}

function canvasRenderer(pageId: string) {
  const made = pageRenderer(ck, pageId)
  cleanups.push(() => made.destroy())
  return made
}

function openedDocument({ drawn, board = false }: { drawn: boolean; board?: boolean }) {
  const { graph, pageId } = squaresGraph()
  const shown = canvasRenderer(pageId)
  if (board) {
    shown.pageDotGrid = BOARD_GRID
  }
  if (drawn) {
    drawTiles(shown, graph)
  }
  let unsaved = false
  const document: CoverDocument = {
    graph,
    renderer: shown,
    canvasRenderers: [shown],
    hasUnsavedChanges: () => unsaved,
    state: {
      currentPageId: pageId,
      canvasVersion: 1,
      documentKind: board ? 'board' : 'design',
      canvasView: EDIT_VIEW,
      hostRestrictions: NO_HOST_RESTRICTIONS
    }
  }
  return {
    document,
    renderer: shown,
    pageId,
    edit: () => {
      graph.updateNode(expectDefined(graph.getChildren(pageId)[0], 'square').id, { x: 900 })
      unsaved = true
    }
  }
}

function chooseFrameAsThumbnail(graph: SceneGraph, pageId: string): string {
  const frame = graph.createNode('FRAME', pageId, { x: 0, y: 200, width: 300, height: 160 })
  setDocumentThumbnail(graph, frame.id)
  return frame.id
}

/** A wait that takes no time, counts its steps, and runs `onStep` with each step's number. */
function steppedWait(onStep: (step: number) => void = () => undefined) {
  const counted = { steps: 0 }
  const wait: CoverWait = () => {
    counted.steps++
    onStep(counted.steps)
    return Promise.resolve()
  }
  return { wait, counted }
}

/** A wait that holds every job using it until `release`. */
function heldWait() {
  const gate: { release?: () => void } = {}
  const held = new Promise<void>((resolve) => {
    gate.release = resolve
  })
  const wait: CoverWait = () => held
  return { wait, release: () => gate.release?.() }
}

describe('cover from the shown canvas', () => {
  test('reads the tiles of whichever canvas renderer drew the page', () => {
    const { graph, pageId } = squaresGraph()
    const overlays = canvasRenderer(pageId)
    const scene = canvasRenderer(pageId)
    drawTiles(scene, graph)
    const state = { canvasVersion: 1 }

    expect(homeCardCoverFromTiles({ graph, canvasRenderers: [overlays], state })).toBeNull()
    expect(
      homeCardCoverFromTiles({ graph, canvasRenderers: [overlays, scene], state })
    ).not.toBeNull()
  })

  test('reads the tiles the editor drew after a change that redraws nothing', () => {
    const editor = createEditor()
    cleanups.push(() => editor.dispose())
    const pageId = editor.state.currentPageId
    for (let index = 0; index < 6; index++) {
      editor.graph.createNode('RECTANGLE', pageId, {
        x: index * 120,
        y: 0,
        width: 100,
        height: 100
      })
    }
    editor.requestRender()
    const scene = canvasRenderer(pageId)
    const drawFrames = () => {
      for (let frame = 0; frame < 60; frame++) {
        scene.renderFromEditorState(editor.state, editor.graph, null, 800, 400, false, 'scene')
      }
    }
    const cover = () =>
      homeCardCoverFromTiles({ graph: editor.graph, canvasRenderers: [scene], state: editor.state })

    drawFrames()
    expect(cover()).not.toBeNull()

    editor.requestRefresh()
    drawFrames()
    expect(cover()).not.toBeNull()
  })

  test('gives none for a layer chosen as thumbnail, which is drawn alone', () => {
    const { document } = openedDocument({ drawn: false })
    chooseFrameAsThumbnail(document.graph, document.state.currentPageId)
    for (const canvas of document.canvasRenderers) {
      drawTiles(canvas, document.graph)
    }

    expect(homeCardCoverFromTiles(document)).toBeNull()
  })

  test('draws a board from the scene, without the dot grid its tiles carry', () => {
    const { document, renderer, pageId } = openedDocument({ drawn: true, board: true })

    const withoutGrid = renderThumbnail(ck, renderer, document.graph, pageId, 800, 450, 'letterbox')

    expect(homeCardCoverFromTiles(document)).toBeNull()
    expect(drawHomeCardCover(document, renderer)).toEqual(expectDefined(withoutGrid, 'board cover'))
  })

  test('draws a layer chosen as thumbnail alone from the scene', () => {
    const { document, renderer, pageId } = openedDocument({ drawn: true })
    const frameId = chooseFrameAsThumbnail(document.graph, pageId)

    const alone = renderThumbnail(ck, renderer, document.graph, pageId, 800, 450, 'letterbox', [
      frameId
    ])

    expect(drawHomeCardCover(document, renderer)).toEqual(expectDefined(alone, 'frame cover'))
  })

  test('composes the cover from tiles that hold the page', async () => {
    const { document, renderer, pageId } = openedDocument({ drawn: true })

    expect(await coverFromShownTiles(document, renderer, pageId)).toBeInstanceOf(Uint8Array)
  })

  test('gives the cover once the tiles come to hold the page while it waits', async () => {
    const { document, renderer, pageId } = openedDocument({ drawn: false })
    const { wait, counted } = steppedWait((step) => {
      if (step === 2) drawTiles(renderer, document.graph)
    })

    expect(await coverFromShownTiles(document, renderer, pageId, wait)).toBeInstanceOf(Uint8Array)
    expect(counted.steps).toBe(2)
  })

  test('gives none when the tiles do not hold the page in time', async () => {
    const { document, renderer, pageId } = openedDocument({ drawn: false })
    const { wait, counted } = steppedWait()

    expect(await coverFromShownTiles(document, renderer, pageId, wait)).toBeNull()
    expect(counted.steps).toBe(20)
  })

  test('gives none at once while the document has unsaved changes', async () => {
    const { document, renderer, pageId, edit } = openedDocument({ drawn: true })
    edit()
    const { wait, counted } = steppedWait()

    expect(await coverFromShownTiles(document, renderer, pageId, wait)).toBeNull()
    expect(counted.steps).toBe(0)
  })

  test('gives none once the document is edited while it waits', async () => {
    const { document, renderer, pageId, edit } = openedDocument({ drawn: false })
    const { wait, counted } = steppedWait((step) => {
      if (step === 2) edit()
    })

    expect(await coverFromShownTiles(document, renderer, pageId, wait)).toBeNull()
    expect(counted.steps).toBe(2)
  })

  test('composes the cover from tiles shown on a display-p3 screen', async () => {
    const { document, renderer, pageId } = openedDocument({ drawn: false })
    renderer.presentationColorSpace = 'display-p3'
    drawTiles(renderer, document.graph)

    expect(await coverFromShownTiles(document, renderer, pageId)).toBeInstanceOf(Uint8Array)
  })

  test('ends when the tab closes while it waits', async () => {
    const { document, renderer, pageId } = openedDocument({ drawn: false })
    const { wait, counted } = steppedWait((step) => {
      if (step === 2) forgetOpenedFigCover(document)
    })

    expect(await coverFromShownTiles(document, renderer, pageId, wait)).toBeNull()
    expect(counted.steps).toBe(2)
  })

  test('gives none when the canvas left the page', async () => {
    const { document, renderer, pageId } = openedDocument({ drawn: true })
    document.state.currentPageId = 'other-page'

    expect(await coverFromShownTiles(document, renderer, pageId)).toBeNull()
  })

  test('gives none when the renderer is destroyed', async () => {
    const { document, renderer, pageId } = openedDocument({ drawn: true })
    renderer.destroy()

    expect(await coverFromShownTiles(document, renderer, pageId)).toBeNull()
  })

  test('gives none when another renderer replaced the one it waited on', async () => {
    const { document, renderer, pageId } = openedDocument({ drawn: true })
    const replacement = canvasRenderer(pageId)
    drawTiles(replacement, document.graph)
    document.renderer = replacement
    document.canvasRenderers = [replacement]

    expect(await coverFromShownTiles(document, renderer, pageId)).toBeNull()
  })
})

describe('cover jobs', () => {
  test('a tab opening a file whose closed tab still waited gets its own cover job', async () => {
    const path = 'C:/Designs/reopened.fig'
    const closing = openedDocument({ drawn: false })
    closing.document.renderer = null
    const held = heldWait()
    const closingJob = refreshOpenedFigCover(path, closing.document, held.wait)
    forgetOpenedFigCover(closing.document)

    const reopened = openedDocument({ drawn: false })
    let read = false
    const { graph } = reopened.document
    Object.defineProperty(reopened.document, 'graph', {
      get: () => {
        read = true
        return graph
      }
    })
    cleanups.push(() => forgetOpenedFigCover(reopened.document))
    await refreshOpenedFigCover(path, reopened.document, steppedWait().wait)
    held.release()
    await closingJob

    expect(read).toBe(true)
  })

  test('draws a layer chosen as thumbnail at once, without waiting for tiles', async () => {
    const chosen = openedDocument({ drawn: false })
    chooseFrameAsThumbnail(chosen.document.graph, chosen.pageId)
    const sceneDraw = spyOn(chosen.renderer, 'withoutTextEdit')
    const { wait, counted } = steppedWait()
    cleanups.push(() => forgetOpenedFigCover(chosen.document))
    await refreshOpenedFigCover('C:/Designs/chosen.fig', chosen.document, wait)

    expect(sceneDraw).toHaveBeenCalled()
    expect(counted.steps).toBe(0)
  })

  test('draws a board at once from the scene, without waiting for tiles', async () => {
    const board = openedDocument({ drawn: false, board: true })
    const sceneDraw = spyOn(board.renderer, 'withoutTextEdit')
    const { wait, counted } = steppedWait()
    cleanups.push(() => forgetOpenedFigCover(board.document))
    await refreshOpenedFigCover('C:/Designs/board.jam', board.document, wait)

    expect(sceneDraw).toHaveBeenCalled()
    expect(counted.steps).toBe(0)
  })

  test('draws no cover of a document edited while it waited for its renderer', async () => {
    const chosen = openedDocument({ drawn: false })
    chooseFrameAsThumbnail(chosen.document.graph, chosen.pageId)
    chosen.document.renderer = null
    const sceneDraw = spyOn(chosen.renderer, 'withoutTextEdit')
    const { wait } = steppedWait((step) => {
      if (step !== 2) return
      chosen.edit()
      chosen.document.renderer = chosen.renderer
    })
    cleanups.push(() => forgetOpenedFigCover(chosen.document))
    await refreshOpenedFigCover('C:/Designs/edited.fig', chosen.document, wait)

    expect(sceneDraw).not.toHaveBeenCalled()
  })

  test('a second request for a file whose tab is still open is skipped', async () => {
    const running = openedDocument({ drawn: false })
    running.document.renderer = null
    const held = heldWait()
    const runningJob = refreshOpenedFigCover('C:/Designs/shown.fig', running.document, held.wait)

    const again = openedDocument({ drawn: false })
    let read = false
    const { graph } = again.document
    Object.defineProperty(again.document, 'graph', {
      get: () => {
        read = true
        return graph
      }
    })

    expect(refreshOpenedFigCover('C:/Designs/shown.fig', again.document)).toBeNull()
    forgetOpenedFigCover(running.document)
    held.release()
    await runningJob
    expect(read).toBe(false)
  })
})

describe('page picture from the shown canvas', () => {
  const size = { width: 144, height: 104 }

  test('waits for the tiles, then covers the whole page in the document’s color space', () => {
    const { document, renderer, pageId } = openedDocument({ drawn: false })
    expect(readCachedThumbnail(renderer, document.graph, pageId, size, 1)).toBeNull()

    drawTiles(renderer, document.graph)
    const picture = expectDefined(
      readCachedThumbnail(renderer, document.graph, pageId, size, 1),
      'page picture'
    )
    expect(picture.bounds).toEqual({ minX: 0, minY: 0, maxX: 700, maxY: 100 })
    expect(picture.pixels).toMatchObject({
      width: size.width,
      colorSpace: document.graph.documentColorSpace
    })
  })

  test('is left out once the page changed since its tiles were drawn', () => {
    const { document, renderer, pageId } = openedDocument({ drawn: true })
    expect(readCachedThumbnail(renderer, document.graph, pageId, size, 2)).toBeNull()
  })
})

import { expect, test } from 'bun:test'

import { pick } from 'es-toolkit'

import type { CanvasKit } from '@open-pencil/canvaskit'
import { createEditor } from '@open-pencil/core'
import type { SkiaRenderer } from '@open-pencil/core/canvas'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import { fontManager } from '#core/text/font/manager'

/** A canvas whose fonts measure text only once `fonts.ready` is set, as a face still loading. */
function canvas(fonts: { ready: boolean }) {
  return asDouble<SkiaRenderer>({
    fontsLoaded: true,
    whenFontsLoaded: async () => undefined,
    measureTextNode: () => (fonts.ready ? { width: 234, height: 29 } : null),
    nodeFontReadiness: () => (fonts.ready ? 'ready' : 'pending'),
    syncFontGeneration: () => undefined,
    invalidateAllPictures: () => undefined,
    invalidateNodePicture: () => undefined,
    invalidateVectorPath: () => undefined,
    redrawNode: () => undefined,
    tiledScene: asDouble<SkiaRenderer['tiledScene']>({
      invalidateNode: () => undefined,
      invalidateStructure: () => undefined
    })
  })
}

// An agent edits a document in a background tab, which has no canvas while the tab in front has.
// Its text waited for fonts in the document in front, which never laid it out again.
test('text edited in a document without a canvas is laid out in it once its fonts load', async () => {
  const fonts = { ready: false }
  const front = createEditor({ loadFont: async () => null })
  const background = createEditor({
    loadFont: async () => {
      fonts.ready = true
      return null
    }
  })
  const pageId = background.state.currentPageId
  const row = background.graph.createNode('FRAME', pageId, {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG'
  })
  const label = background.graph.createNode('TEXT', row.id, {
    text: 'Label',
    textAutoResize: 'WIDTH_AND_HEIGHT',
    width: 40,
    height: 20
  })
  const resized = createDeferred<undefined>()
  const stop = background.onEditorEvent('node:updated', (id, changes) => {
    if (id === label.id && changes.width === 234) resized.resolve(undefined)
  })
  try {
    front.setCanvasKit(asDouble<CanvasKit>({}), canvas(fonts))

    background.updateNode(label.id, { text: 'A longer label' })
    await resized.promise

    const size = (id: string) => pick(background.graph.getNode(id) ?? label, ['width', 'height'])
    expect(size(label.id)).toEqual({ width: 234, height: 29 })
    expect(size(row.id)).toEqual({ width: 234, height: 29 })
  } finally {
    stop()
    background.dispose()
    front.dispose()
  }
})

// A recovered copy open beside its original holds layers with the same ids. Sizing an edited text
// measures a copy of it, which matches either document's layer by id.
test('text edited in one of two documents with the same layer ids is laid out in that one', async () => {
  const fonts = { ready: false }
  const front = createEditor({ loadFont: async () => null })
  const background = createEditor({
    loadFont: async () => {
      fonts.ready = true
      return null
    }
  })
  const text = { text: 'Label', textAutoResize: 'WIDTH_AND_HEIGHT', width: 40, height: 20 } as const
  const shared = front.graph.createNode('TEXT', front.state.currentPageId, text).id
  background.graph.createNodeWithId(shared, 'TEXT', background.state.currentPageId, text)
  const resized = createDeferred<undefined>()
  const stop = background.onEditorEvent('node:updated', (id, changes) => {
    if (id === shared && changes.width === 234) resized.resolve(undefined)
  })
  try {
    front.setCanvasKit(asDouble<CanvasKit>({}), canvas(fonts))

    background.updateNode(shared, { text: 'A longer label' })
    expect(fontManager.isNodeBlocked(front.graph, shared)).toBe(false)
    await resized.promise

    expect(background.graph.getNode(shared)?.width).toBe(234)
    expect(front.graph.getNode(shared)?.width).toBe(40)
  } finally {
    stop()
    background.dispose()
    front.dispose()
  }
})

import { afterEach, describe, expect, test } from 'bun:test'

import type { CanvasKit } from '@open-pencil/canvaskit'
import { createEditor } from '@open-pencil/core'
import type { SkiaRenderer } from '@open-pencil/core/canvas'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import { createPageLayouts } from '#core/editor/pages/layouts'
import {
  getTextMeasurer,
  measureTextForLayout,
  setTextMeasurer
} from '#core/layout/text/measurement'

const initialMeasurer = getTextMeasurer()
afterEach(() => setTextMeasurer(initialMeasurer))

/** An editor with two pages, each holding a card, and a page laid out on the first. */
function laidOutFirstPage() {
  const editor = createEditor()
  const first = editor.state.currentPageId
  const second = editor.graph.addPage('Second').id
  const card = editor.graph.createNode('FRAME', first, { name: 'Card', width: 100, height: 50 })
  const otherCard = editor.graph.createNode('FRAME', second, { name: 'Card', width: 100 })
  const layouts = createPageLayouts(editor)
  layouts.record(first)
  return { editor, first, card, otherCard, layouts }
}

describe('a page laid out before', () => {
  test('stays laid out until a layer on it changes', () => {
    const { editor, first, card, layouts } = laidOutFirstPage()
    expect(layouts.isCurrent(first)).toBe(true)

    editor.graph.updateNode(card.id, { width: 120 })

    expect(layouts.isCurrent(first)).toBe(false)
    editor.dispose()
  })

  test("stays laid out through layout's own writes and edits on other pages", () => {
    const { editor, first, card, otherCard, layouts } = laidOutFirstPage()

    editor.graph.withLayoutMutations(() => editor.graph.updateNode(card.id, { height: 60 }))
    editor.graph.updateNode(otherCard.id, { width: 140 })

    expect(layouts.isCurrent(first)).toBe(true)
    editor.dispose()
  })

  test('needs layout again once the text measurer changes', () => {
    const { editor, first, layouts } = laidOutFirstPage()

    setTextMeasurer(() => ({ width: 10, height: 10 }))

    expect(layouts.isCurrent(first)).toBe(false)
    editor.dispose()
  })

  test('needs layout again in a replaced document, whose pages can share ids', () => {
    const { editor, first, layouts } = laidOutFirstPage()

    editor.replaceGraph(new SceneGraph())

    expect(layouts.isCurrent(first)).toBe(false)
    editor.dispose()
  })

  test('was never laid out until recorded', () => {
    const { editor, layouts } = laidOutFirstPage()
    const third = editor.graph.addPage('Third').id

    expect(layouts.isCurrent(third)).toBe(false)
    editor.dispose()
  })
})

for (const [scenario, fontsPending, releaseOther] of [
  ['when its fonts are ready', false, false],
  ['after its fonts finish loading', true, false],
  ['when another canvas is removed during layout', false, true]
] as const) {
  test(`a replaced page uses its own renderer ${scenario}`, async () => {
    const editor = createEditor({ loadFont: async () => null })
    const other = createEditor()
    const ck = asDouble<CanvasKit>({})
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const row = graph.createNode('FRAME', page.id, {
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    })
    const text = graph.createNode('TEXT', row.id, {
      text: 'Recovered text',
      textAutoResize: 'WIDTH_AND_HEIGHT',
      width: 100,
      height: 100
    })
    const fontGate = createDeferred<undefined>()
    const textResized = createDeferred<undefined>()
    let ready = !fontsPending
    function renderer(width: number, height: number, waitForFonts = false) {
      return asDouble<SkiaRenderer>({
        get fontsLoaded() {
          return !waitForFonts || ready
        },
        whenFontsLoaded: () => fontGate.promise,
        measureTextNode: () => (!waitForFonts || ready ? { width, height } : null),
        nodeFontReadiness: () => 'ready',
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

    const stop = editor.onEditorEvent('node:updated', (id, changes) => {
      if (id === text.id && changes.height === 22) textResized.resolve(undefined)
    })
    try {
      const otherRenderer = renderer(100, 100)
      editor.setCanvasKit(ck, renderer(54, 22, true))
      other.setCanvasKit(ck, otherRenderer)
      editor.replaceGraph(graph)

      const prepared = await editor.preparePage(page.id, {
        onProgress: ({ phase }) => {
          if (releaseOther && phase === 'layout') other.removeCanvasRenderer(otherRenderer)
        }
      })

      expect(prepared?.pageId).toBe(page.id)
      if (fontsPending) {
        expect(graph.getNode(text.id)?.height).toBe(100)
        ready = true
        fontGate.resolve(undefined)
        await textResized.promise
      }
      expect(graph.getNode(text.id)?.height).toBe(22)
      expect(graph.getNode(row.id)?.height).toBe(22)
      // The document's text measures with its own canvas, whichever attached last.
      const otherText = { ...text, width: 17, height: 18 }
      expect(measureTextForLayout(otherText)).toEqual({ width: 54, height: 22 })
    } finally {
      stop()
      fontGate.resolve(undefined)
      other.dispose()
      editor.dispose()
    }
  })
}

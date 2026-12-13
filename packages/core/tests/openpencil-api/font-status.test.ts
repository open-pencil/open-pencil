import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { savedGlyphs } from '#core-tests/helpers/saved-glyphs'
import { getTool } from '#core-tests/helpers/tools'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { OpenPencilAPI } from '@open-pencil/core/openpencil-api'
import { SceneGraph } from '@open-pencil/scene-graph'

let renderer: SkiaRenderer

beforeAll(async () => {
  const ck = await getCanvasKit()
  const surface = ck.MakeSurface(64, 64)
  if (!surface) {
    throw new Error('Could not create CanvasKit surface')
  }
  renderer = new SkiaRenderer(ck, surface)
})

afterAll(() => renderer.destroy())

function savedGlyphText() {
  const graph = new SceneGraph()
  const node = graph.createNode('TEXT', graph.getPages()[0].id, {
    text: 'Hello',
    fontFamily: 'Acme Condensed',
    fontWeight: 400,
    derivedTextGlyphs: savedGlyphs('Hello')
  })
  const figma = new FigmaAPI(graph)
  figma.setRenderer(renderer)
  return { node, figma }
}

describe('openpencil getFontStatus', () => {
  test('reports the text open on the canvas as laid out live, not from its saved glyphs', () => {
    const { node, figma } = savedGlyphText()
    const statuses = () =>
      new OpenPencilAPI(figma).getFontStatus().issues.map((issue) => issue.status)

    expect(statuses()).toEqual(['saved-glyphs'])
    renderer.editingTextId = node.id
    try {
      expect(statuses()).not.toContain('saved-glyphs')
    } finally {
      renderer.editingTextId = null
    }
  })
})

describe('get_font_status document scope', () => {
  test('reports the text open on the canvas as laid out live, like the page scope', async () => {
    const { node, figma } = savedGlyphText()
    const statuses = async () => {
      const status = (await getTool('get_font_status').execute(figma, {
        scope: 'document'
      })) as { issues: { status: string }[] }
      return status.issues.map((issue) => issue.status)
    }

    expect(await statuses()).toEqual(['saved-glyphs'])
    renderer.editingTextId = node.id
    try {
      expect(await statuses()).not.toContain('saved-glyphs')
    } finally {
      renderer.editingTextId = null
    }
  })
})
